//! Transport MIDI réel par midir : la fonction de rappel de midir horodate chaque message et le
//! dépose dans une file que `try_recv` vide sans bloquer.

use std::fmt;
use std::sync::mpsc::{self, Receiver};
use std::sync::OnceLock;
use std::time::Instant;

use midir::{Ignore, MidiInput as MidirInput, MidiInputConnection};

use super::{MidiMappingError, MidiMessage, MidiTransport};

/// Nom de client MIDI annoncé au système.
const CLIENT_NAME: &str = "rro";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MidiError {
    /// Le système MIDI n'a pas pu s'initialiser.
    Init(String),
    /// Aucun port ne correspond (ou plusieurs, sans nom exact) ; `available` liste les ports.
    PortNotFound {
        port: String,
        available: Vec<String>,
    },
    /// Le port existe mais n'a pas pu s'ouvrir (déjà pris par une autre application…).
    Connect(String),
    /// Le mapping du contrôleur est invalide.
    Mapping(MidiMappingError),
}

impl fmt::Display for MidiError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            MidiError::Init(message) => write!(f, "MIDI : {message}"),
            MidiError::PortNotFound { port, available } if available.is_empty() => {
                write!(f, "port MIDI « {port} » introuvable : aucun port d'entrée")
            }
            MidiError::PortNotFound { port, available } => write!(
                f,
                "port MIDI « {port} » introuvable ; ports d'entrée : {}",
                available.join(", ")
            ),
            MidiError::Connect(message) => write!(f, "MIDI : ouverture impossible : {message}"),
            MidiError::Mapping(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for MidiError {}

fn client() -> Result<MidirInput, MidiError> {
    let mut input = MidirInput::new(CLIENT_NAME).map_err(|e| MidiError::Init(e.to_string()))?;
    // SysEx, horloge et Active Sensing ne servent à aucun contrôle.
    input.ignore(Ignore::All);
    Ok(input)
}

/// Noms des ports d'entrée MIDI visibles ; un port dont le nom est illisible est omis.
pub fn list_ports() -> Result<Vec<String>, MidiError> {
    let input = client()?;
    Ok(input
        .ports()
        .iter()
        .filter_map(|p| input.port_name(p).ok())
        .collect())
}

/// Origine des horodatages monotones, partagée avec `TurntableState::timestamp_us`.
fn epoch() -> Instant {
    static EPOCH: OnceLock<Instant> = OnceLock::new();
    *EPOCH.get_or_init(Instant::now)
}

fn now_us() -> u64 {
    epoch().elapsed().as_micros() as u64
}

/// Port d'entrée MIDI ouvert par midir. Le fermer (drop) ferme la connexion.
pub struct MidirTransport {
    port_name: String,
    messages: Receiver<MidiMessage>,
    _connection: MidiInputConnection<()>,
}

impl MidirTransport {
    /// Ouvre le port nommé `port` : nom exact, sinon le seul port dont le nom contient `port`
    /// sans tenir compte de la casse.
    pub fn open(port: &str) -> Result<Self, MidiError> {
        epoch();
        let input = client()?;
        let ports = input.ports();
        let names: Vec<String> = ports
            .iter()
            .map(|p| input.port_name(p).unwrap_or_default())
            .collect();
        let wanted = port.to_lowercase();
        let index = names.iter().position(|n| n == port).or_else(|| {
            let mut partial = names
                .iter()
                .enumerate()
                .filter(|(_, n)| n.to_lowercase().contains(&wanted));
            match (partial.next(), partial.next()) {
                (Some((i, _)), None) => Some(i),
                _ => None,
            }
        });
        let Some(index) = index else {
            return Err(MidiError::PortNotFound {
                port: port.to_string(),
                available: names.into_iter().filter(|n| !n.is_empty()).collect(),
            });
        };
        let (sender, messages) = mpsc::channel();
        let connection = input
            .connect(
                &ports[index],
                "rro-entree",
                move |_stamp, bytes, _| {
                    // Horodaté sur notre horloge, pas celle de midir (dont l'origine dépend du
                    // système) : `now_us` et les messages se comparent. Une file fermée (entrée
                    // fermée) est sans conséquence.
                    let _ = sender.send(MidiMessage {
                        timestamp_us: now_us(),
                        bytes: bytes.to_vec(),
                    });
                },
                (),
            )
            .map_err(|e| MidiError::Connect(e.to_string()))?;
        Ok(Self {
            port_name: names[index].clone(),
            messages,
            _connection: connection,
        })
    }

    pub fn port_name(&self) -> &str {
        &self.port_name
    }
}

impl MidiTransport for MidirTransport {
    fn try_recv(&mut self) -> Option<MidiMessage> {
        self.messages.try_recv().ok()
    }

    fn now_us(&self) -> u64 {
        now_us()
    }
}
