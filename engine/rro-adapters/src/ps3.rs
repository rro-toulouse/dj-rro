//! Platine PS3, lue par son dongle USB (`12BA:0140`, ADR 0018).
//!
//! Le format des rapports vient de PlasticBand (`Docs/Instruments/Turntable/PS3.md`), confirmé par
//! les captures de la vraie platine (`docs/hardware/ps3-webhid.md`), sauf le bouton rouge et le
//! côté gauche, jamais vus sur le matériel.

mod calibrator;
mod decoder;

pub use calibrator::{Ps3Calibrator, Ps3Measure};
pub use decoder::Ps3Decoder;

/// Taille d'un rapport, qui n'a pas d'identifiant.
pub const REPORT_LEN: usize = 27;

/// Crossfader et dial d'une platine éteinte : le dongle continue d'envoyer un état neutre. Allumée,
/// leur bruit ne les laisse jamais figés plus de 32 ms (`docs/hardware/ps3-webhid.md`).
const OFF_POSITION: u16 = 512;

/// Les mesures brutes d'un rapport.
#[derive(Debug, Clone, Copy)]
struct RawReport {
    /// Vitesse du plateau, en unités, + = sens horaire. Les deux côtés sont réunis : le plateau
    /// absent reste à 128.
    platter: i32,
    /// Positions de 0 à 1023.
    crossfader: u16,
    effects_dial: u16,
}

impl RawReport {
    /// `None` si `report` n'a pas la taille d'un rapport.
    fn read(report: &[u8]) -> Option<Self> {
        let report: &[u8; REPORT_LEN] = report.try_into().ok()?;
        let ten_bits = |i: usize| u16::from_le_bytes([report[i], report[i + 1]]) & 0x3FF;
        Some(Self {
            platter: i32::from(report[5]) + i32::from(report[6]) - 256,
            crossfader: ten_bits(21),
            effects_dial: ten_bits(19),
        })
    }

    /// Le rapport peut être celui d'une platine éteinte.
    fn is_neutral(&self) -> bool {
        (self.crossfader, self.effects_dial) == (OFF_POSITION, OFF_POSITION)
    }
}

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
