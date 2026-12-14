//! Script d'inputs : `[{"at": <Output Clock en frames>, "cmd": "play" | "pause" | "seek" | "input" | "override", …}]`.
//! `seek` prend `arg_us` ; `input` prend `crossfader` (position du Crossfader, [−1 ; +1]),
//! `platter_speed` (tours/s) et `buttons` (`["green", "red", …]`), au moins un des trois : un
//! champ absent garde sa dernière valeur ; `override` prend `source` et `target` (cible, ou
//! `null` pour libérer) ; `euphoria` prend `on` (booléen) ; `rewind` lance le Rewind.

use std::fmt;

use rro_core::{
    buttons, frames_from_us, Command, OverrideSource, TransportCommand, TurntableState,
};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Cmd {
    Play,
    Pause,
    Seek,
    Input,
    Override,
    Euphoria,
    Rewind,
}

#[derive(Debug, Deserialize)]
struct Entree {
    at: i64,
    cmd: Cmd,
    arg_us: Option<i64>,
    crossfader: Option<f32>,
    platter_speed: Option<f32>,
    buttons: Option<Vec<String>>,
    /// Dial d'effets, position absolue dans [0 ; 1] (le moteur n'en garde que les variations).
    effects_dial: Option<f32>,
    /// `override` : "centre", "euphoria" ou "rewind".
    source: Option<String>,
    /// `override` : cible, ou `null` (ou absente) pour libérer la source.
    target: Option<f32>,
    /// `euphoria` : active (`true`) ou désactive (`false`) l'Euphoria.
    on: Option<bool>,
}

/// Commande planifiée : appliquée au début du premier buffer dont l'Output Clock de départ est ≥ `at`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Scheduled {
    pub at: i64,
    pub command: Command,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Script {
    commands: Vec<Scheduled>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScriptError(pub String);

impl fmt::Display for ScriptError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "script invalide : {}", self.0)
    }
}

impl std::error::Error for ScriptError {}

/// Noms des boutons du script, dans l'ordre des bits logiques.
const BOUTONS: [(&str, u32); 6] = [
    ("green", buttons::GREEN),
    ("red", buttons::RED),
    ("blue", buttons::BLUE),
    ("euphoria", buttons::EUPHORIA),
    ("plus", buttons::PLUS),
    ("minus", buttons::MINUS),
];

fn bits_des_boutons(noms: &[String]) -> Result<u32, String> {
    noms.iter().try_fold(0, |bits, nom| {
        BOUTONS
            .iter()
            .find(|(n, _)| n == nom)
            .map(|(_, bit)| bits | bit)
            .ok_or_else(|| {
                let possibles: Vec<&str> = BOUTONS.iter().map(|(n, _)| *n).collect();
                format!("bouton inconnu « {nom} » ({})", possibles.join(", "))
            })
    })
}

impl Script {
    pub fn parse(json: &str) -> Result<Self, ScriptError> {
        let entrees: Vec<Entree> =
            serde_json::from_str(json).map_err(|e| ScriptError(e.to_string()))?;
        let mut commands = Vec::with_capacity(entrees.len());
        // Dernier état d'input : un champ absent garde sa dernière valeur.
        let mut etat = TurntableState::default();
        for (index, entree) in entrees.into_iter().enumerate() {
            if let Some(precedente) = commands.last().map(|c: &Scheduled| c.at) {
                if entree.at < precedente {
                    return Err(ScriptError(format!(
                        "commande {index} : at = {} après at = {precedente}, les at doivent croître",
                        entree.at
                    )));
                }
            }
            let command = match entree.cmd {
                Cmd::Play => TransportCommand::Play.into(),
                Cmd::Pause => TransportCommand::Pause.into(),
                Cmd::Seek => {
                    let us = entree.arg_us.ok_or_else(|| {
                        ScriptError(format!("commande {index} : seek sans arg_us"))
                    })?;
                    TransportCommand::Seek(frames_from_us(us)).into()
                }
                Cmd::Input => {
                    if entree.crossfader.is_none()
                        && entree.platter_speed.is_none()
                        && entree.buttons.is_none()
                        && entree.effects_dial.is_none()
                    {
                        return Err(ScriptError(format!(
                            "commande {index} : input sans crossfader, platter_speed, buttons ni effects_dial"
                        )));
                    }
                    if let Some(dial) = entree.effects_dial {
                        etat.effects_dial = dial;
                    }
                    if let Some(crossfader) = entree.crossfader {
                        etat.crossfader = crossfader;
                    }
                    if let Some(platter_speed) = entree.platter_speed {
                        etat.platter_speed = platter_speed;
                    }
                    if let Some(noms) = &entree.buttons {
                        etat.buttons = bits_des_boutons(noms)
                            .map_err(|e| ScriptError(format!("commande {index} : {e}")))?;
                    }
                    Command::Input(etat)
                }
                Cmd::Rewind => Command::TriggerRewind,
                Cmd::Euphoria => {
                    let on = entree.on.ok_or_else(|| {
                        ScriptError(format!("commande {index} : euphoria sans on"))
                    })?;
                    Command::SetEuphoria(on)
                }
                Cmd::Override => {
                    let nom = entree.source.as_deref().ok_or_else(|| {
                        ScriptError(format!("commande {index} : override sans source"))
                    })?;
                    let source = match nom {
                        "centre" => OverrideSource::Centre,
                        "euphoria" => OverrideSource::Euphoria,
                        "rewind" => OverrideSource::Rewind,
                        autre => {
                            return Err(ScriptError(format!(
                                "commande {index} : source d'override inconnue « {autre} » (centre, euphoria ou rewind)"
                            )))
                        }
                    };
                    Command::CrossfaderOverride {
                        source,
                        target: entree.target,
                    }
                }
            };
            commands.push(Scheduled {
                at: entree.at,
                command,
            });
        }
        Ok(Self { commands })
    }

    pub fn commands(&self) -> &[Scheduled] {
        &self.commands
    }
}
