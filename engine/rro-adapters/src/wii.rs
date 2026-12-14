//! Platine Wii, branchée sur une Wiimote (PRD M3, engine.md §9).
//!
//! Décodage des 6 octets d'extension d'après WiiBrew et l'émulation de Dolphin, confirmé par les
//! captures de la vraie platine (`docs/hardware/wii-turntable.md`).
//!
//! Tout est pur et compile sans feature, en wasm32 compris (PRD M15) : seuls le transport HID et
//! la boucle de lecture native (`transport`) dépendent de `hidapi`, derrière le feature `wii`.

use std::time::Duration;

use rro_core::ports::{SettingsError, SettingsStore};
use rro_core::{buttons, TurntableState};
use serde::{Deserialize, Serialize};

pub mod calibration;
mod capture;
mod decoder;
#[cfg(feature = "wii")]
mod transport;

pub use crate::platter_speed::PlatterSpeedWindow;
pub use capture::{parse_capture, CaptureRecord};
pub use decoder::{extension, DialFilter, WiiDecoder, PLATTER_WINDOW};
#[cfg(feature = "wii")]
pub use transport::{
    drain_pending, initialize, next_extension, HidTransport, WiiError, WiiOptions, WiiTransport,
    WiiTurntableInput,
};

/// Boutons actifs à l'état bas (bit à 0 = appuyé) : indiqué par l'émulation de Dolphin et
/// confirmé par la capture de la vraie platine (`engine/tests/hardware/wii/boutons.jsonl`).
const BUTTONS_ACTIVE_LOW: bool = true;

/// Boutons de la platine, polarité déjà appliquée (`true` = appuyé).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct RawButtons {
    pub right_green: bool,
    pub right_red: bool,
    pub right_blue: bool,
    pub left_green: bool,
    pub left_red: bool,
    pub left_blue: bool,
    pub euphoria: bool,
    pub plus: bool,
    pub minus: bool,
}

/// Champs bruts d'un rapport d'extension, sans interprétation du côté de montage.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct RawTurntable {
    /// Platine droite (RTT), ticks signés sur 6 bits, + = sens horaire.
    pub right_platter: i8,
    /// Platine gauche (LTT), ticks signés sur 6 bits, + = sens horaire.
    pub left_platter: i8,
    /// Crossfader, 0 (gauche) à 15 (droite).
    pub crossfader: u8,
    /// Dial d'effets, 0 à 31.
    pub dial: u8,
    /// Stick (SX, SY), 0 à 63 chacun.
    pub stick: (u8, u8),
    pub buttons: RawButtons,
}

/// Étend le signe d'un entier de 6 bits.
fn signed6(value: u8) -> i8 {
    ((value << 2) as i8) >> 2
}

/// Décode les 6 octets d'extension (table WiiBrew, bit 7 à bit 0).
pub fn decode(ext: [u8; 6]) -> RawTurntable {
    let bit = |octet: usize, b: u8| (ext[octet] >> b) & 1;

    // RTT<4:3> octet 0 b7-6, RTT<2:1> octet 1 b7-6, RTT<0> octet 2 b7, RTT<5> octet 2 b0.
    let rtt = ((ext[0] >> 6) << 3) | ((ext[1] >> 6) << 1) | bit(2, 7) | (bit(2, 0) << 5);
    // LTT<4:0> octet 3 b4-0, LTT<5> octet 4 b0.
    let ltt = (ext[3] & 0x1F) | (bit(4, 0) << 5);
    // CS<3:0> octet 2 b4-1.
    let crossfader = (ext[2] >> 1) & 0x0F;
    // ED<4:3> octet 2 b6-5, ED<2:0> octet 3 b7-5.
    let dial = (((ext[2] >> 5) & 0x03) << 3) | (ext[3] >> 5);

    let pressed = |octet: usize, b: u8| (bit(octet, b) == 1) != BUTTONS_ACTIVE_LOW;
    RawTurntable {
        right_platter: signed6(rtt),
        left_platter: signed6(ltt),
        crossfader,
        dial,
        stick: (ext[0] & 0x3F, ext[1] & 0x3F),
        buttons: RawButtons {
            left_red: pressed(4, 5),
            minus: pressed(4, 4),
            plus: pressed(4, 2),
            right_red: pressed(4, 1),
            left_blue: pressed(5, 7),
            right_green: pressed(5, 5),
            euphoria: pressed(5, 4),
            left_green: pressed(5, 3),
            right_blue: pressed(5, 2),
        },
    }
}

/// Côté où la platine est montée (option gaucher) : il choisit la platine et les boutons lus.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Left,
    #[default]
    Right,
}

/// Calibration de la platine, enregistrée dans la section `"wii"` des réglages (#58).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct WiiCalibration {
    pub side: Side,
    pub crossfader_min: u8,
    pub crossfader_max: u8,
    /// Tours de platine par tick. Valeur par défaut **provisoire, sans mesure** : un ordre de
    /// grandeur arbitraire que la calibration remplace.
    pub turns_per_tick: f32,
    /// Cadence mesurée des rapports, informative.
    pub report_rate_hz: Option<f32>,
}

impl Default for WiiCalibration {
    fn default() -> Self {
        Self {
            side: Side::Right,
            crossfader_min: 0,
            crossfader_max: 15,
            turns_per_tick: 1.0 / 64.0,
            report_rate_hz: None,
        }
    }
}

/// Provenance d'une calibration chargée.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CalibrationSource {
    /// Relue dans la section `"wii"` des réglages.
    Stored,
    /// Section absente : valeurs par défaut, à annoncer à l'utilisateur.
    Defaults,
}

/// Section des réglages qui contient la calibration de la platine.
const SETTINGS_SECTION: &str = "wii";

impl WiiCalibration {
    /// Charge la calibration ; sans section `"wii"`, les valeurs par défaut.
    pub fn load(store: &dyn SettingsStore) -> Result<(Self, CalibrationSource), SettingsError> {
        match store.load(SETTINGS_SECTION)? {
            Some(json) => serde_json::from_str(&json)
                .map(|c| (c, CalibrationSource::Stored))
                .map_err(|e| SettingsError(format!("section « wii » invalide : {e}"))),
            None => Ok((Self::default(), CalibrationSource::Defaults)),
        }
    }

    pub fn save(&self, store: &mut dyn SettingsStore) -> Result<(), SettingsError> {
        let json = serde_json::to_string(self).map_err(|e| SettingsError(e.to_string()))?;
        store.save(SETTINGS_SECTION, &json)
    }
}

/// Position linéaire de `value` entre `min` et `max`, bornée à [0 ; 1].
fn unit(value: u8, min: u8, max: u8) -> f32 {
    if max <= min {
        return 0.0;
    }
    ((f32::from(value) - f32::from(min)) / (f32::from(max) - f32::from(min))).clamp(0.0, 1.0)
}

/// Normalise un rapport décodé en `TurntableState`. `dt` est l'écart mesuré depuis le rapport
/// précédent ; `timestamp_us` est rempli par l'adapter qui lit les rapports.
pub fn normalize(raw: &RawTurntable, calibration: &WiiCalibration, dt: Duration) -> TurntableState {
    let b = &raw.buttons;
    let (ticks, green, red, blue) = match calibration.side {
        Side::Right => (raw.right_platter, b.right_green, b.right_red, b.right_blue),
        Side::Left => (raw.left_platter, b.left_green, b.left_red, b.left_blue),
    };
    let seconds = dt.as_secs_f32();
    let platter_speed = if seconds > 0.0 {
        f32::from(ticks) * calibration.turns_per_tick / seconds
    } else {
        0.0
    };
    let mut bits = 0;
    for (appuye, bit) in [
        (green, buttons::GREEN),
        (red, buttons::RED),
        (blue, buttons::BLUE),
        (b.euphoria, buttons::EUPHORIA),
        (b.plus, buttons::PLUS),
        (b.minus, buttons::MINUS),
    ] {
        if appuye {
            bits |= bit;
        }
    }
    TurntableState {
        platter_speed,
        buttons: bits,
        // 0 = gauche = Green (−1), maximum = droite = Blue (+1).
        crossfader: unit(
            raw.crossfader,
            calibration.crossfader_min,
            calibration.crossfader_max,
        ) * 2.0
            - 1.0,
        // Dial sans fin : 32 positions par tour, sans bornes à calibrer. Diviser par 32 (et non
        // 31) garde 31 un cran avant 0 : le passage de 31 à 0 compte comme un cran.
        effects_dial: f32::from(raw.dial) / 32.0,
        timestamp_us: 0,
    }
}
