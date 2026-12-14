//! Port d'entrée `InputDevice` et état normalisé `TurntableState` (engine.md §9).
//! Chaque adapter normalise vers ces unités ; le moteur ne voit que des `TurntableState`.

use crate::channel::Controller;

/// Bits logiques de `TurntableState::buttons` : les boutons du côté où la platine est montée,
/// indépendants du contrôleur. Les autres bits sont réservés.
pub mod buttons {
    pub const GREEN: u32 = 1 << 0;
    pub const RED: u32 = 1 << 1;
    pub const BLUE: u32 = 1 << 2;
    pub const EUPHORIA: u32 = 1 << 3;
    pub const PLUS: u32 = 1 << 4;
    pub const MINUS: u32 = 1 << 5;
}

/// Turntable State : état d'un Input Device à un instant, déjà normalisé.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct TurntableState {
    /// Platter Speed : vitesse de la platine en tours/s, signée (+ = sens horaire), déjà normalisée
    /// par l'Input Device. Publiée dans le snapshot ; sans effet audio avant le Scratch (M4).
    pub platter_speed: f32,
    /// Boutons appuyés, en bits logiques `buttons::*`.
    pub buttons: u32,
    /// Position du Crossfader, [−1 ; +1] : −1 = Green, +1 = Blue.
    pub crossfader: f32,
    /// Dial d'effets, [0 ; 1]. Réservé (M5).
    pub effects_dial: f32,
    /// Horodatage d'acquisition en µs. Ignoré en M2 (port `IClock`, M3).
    pub timestamp_us: i64,
}

/// Résolution du Crossfader d'un Input Device.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CrossfaderResolution {
    /// Nombre de positions distinctes (clavier : 9, platine Wii : 16).
    Steps(u16),
    /// Position continue (MIDI, manette analogique).
    Analog,
}

/// Ce que sait faire un Input Device. Description seulement en M2 : le moteur ne s'en sert pas
/// encore pour adapter son filtrage.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct InputCapabilities {
    pub crossfader: CrossfaderResolution,
    pub platter: bool,
    pub effects_dial: bool,
}

/// Port d'entrée (engine.md §9) : un contrôleur physique ou logique qui produit des Turntable
/// States déjà normalisés. Implémenté par les adapters (clavier, platine Wii, MIDI…).
pub trait InputDevice: Send {
    fn id(&self) -> &str;
    fn capabilities(&self) -> InputCapabilities;
    /// Prochain état disponible, sans bloquer ; `None` s'il n'y en a pas.
    fn try_read(&mut self) -> Option<TurntableState>;
}

/// États lus au plus par périphérique et par appel de `InputPump::poll` : le reste attend.
const MAX_READS_PER_DEVICE: usize = 64;

/// Résultat d'un appel de `InputPump::poll`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct PumpReport {
    /// États envoyés au `Controller`.
    pub sent: usize,
    /// États perdus, la file de commandes étant pleine.
    pub dropped: usize,
}

/// Lit des Input Devices et envoie leurs états au `Controller` par la commande `Input`. Elle ne
/// crée aucun thread : l'application l'appelle depuis le thread de son choix.
pub struct InputPump {
    devices: Vec<Box<dyn InputDevice>>,
}

impl InputPump {
    pub fn new(devices: Vec<Box<dyn InputDevice>>) -> Self {
        Self { devices }
    }

    pub fn devices(&self) -> &[Box<dyn InputDevice>] {
        &self.devices
    }

    /// Lit chaque périphérique, dans l'ordre, jusqu'à épuisement (64 états au plus chacun) ; le
    /// dernier état envoyé l'emporte.
    pub fn poll(&mut self, controller: &mut Controller) -> PumpReport {
        let mut report = PumpReport::default();
        for device in &mut self.devices {
            for _ in 0..MAX_READS_PER_DEVICE {
                let Some(state) = device.try_read() else {
                    break;
                };
                match controller.send(state) {
                    Ok(()) => report.sent += 1,
                    Err(_) => report.dropped += 1,
                }
            }
        }
        report
    }
}
