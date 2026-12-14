//! Calibration de la latence (engine.md §2, PRD M7b, #153) : offsets audio et vidéo, enregistrés
//! dans la section `"calibration"` des réglages.

use rro_core::frames_from_us;
use rro_core::ports::{SettingsError, SettingsStore};
use serde::{Deserialize, Serialize};

/// Section des réglages qui contient la calibration de la latence.
const SETTINGS_SECTION: &str = "calibration";

/// Offsets de calibration, en µs. `audio_us` retarde ce que le joueur entend, en plus de la
/// latence de sortie ; `video_us` décale l'affichage.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct LatencyCalibration {
    pub audio_us: i64,
    pub video_us: i64,
}

impl LatencyCalibration {
    /// Charge la calibration ; sans section `"calibration"`, des offsets nuls.
    pub fn load(store: &dyn SettingsStore) -> Result<Self, SettingsError> {
        match store.load(SETTINGS_SECTION)? {
            Some(json) => serde_json::from_str(&json)
                .map_err(|e| SettingsError(format!("section « calibration » invalide : {e}"))),
            None => Ok(Self::default()),
        }
    }

    pub fn save(&self, store: &mut dyn SettingsStore) -> Result<(), SettingsError> {
        let json = serde_json::to_string(self).map_err(|e| SettingsError(e.to_string()))?;
        store.save(SETTINGS_SECTION, &json)
    }

    /// Offsets audio et vidéo en frames à 48 kHz, pour `Command::SetOffsets`.
    pub fn frames(&self) -> (i64, i64) {
        (frames_from_us(self.audio_us), frames_from_us(self.video_us))
    }
}
