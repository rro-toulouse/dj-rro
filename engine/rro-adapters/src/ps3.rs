//! Platine PS3, lue par son dongle USB (`12BA:0140`, ADR 0018).
//!
//! Le format des rapports vient de PlasticBand (`Docs/Instruments/Turntable/PS3.md`), confirmé par
//! les captures de la vraie platine (`docs/hardware/ps3-webhid.md`), sauf le bouton rouge et le
//! côté gauche, jamais vus sur le matériel.

mod decoder;

pub use decoder::Ps3Decoder;

/// Taille d'un rapport, qui n'a pas d'identifiant.
pub const REPORT_LEN: usize = 27;

/// Turntable Calibration de la platine PS3.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Ps3Calibration {
    /// Tours/s par unité de vitesse du plateau, dans le sens horaire.
    pub turns_per_unit_clockwise: f32,
    /// La même échelle dans l'autre sens : les captures des deux sens diffèrent de 20 %.
    pub turns_per_unit_anticlockwise: f32,
    /// Bornes du Crossfader (0 à 1023) : elles donnent −1 et +1.
    pub crossfader_min: u16,
    pub crossfader_max: u16,
    /// Au plus ce nombre d'unités, le plateau est immobile.
    pub dead_zone: u8,
}

impl Default for Ps3Calibration {
    /// Valeurs **provisoires**, tirées des captures d'une seule platine : environ 0,1 tour/s par
    /// unité, et des butées du Crossfader un peu en deçà des extrêmes, à cause de son bruit.
    fn default() -> Self {
        Self {
            turns_per_unit_clockwise: 0.1,
            turns_per_unit_anticlockwise: 0.1,
            crossfader_min: 16,
            crossfader_max: 1008,
            dead_zone: 0,
        }
    }
}
