//! Seam : calibration de la latence dans `settings.json` (PRD M7b, #153, CA-3).

use std::path::PathBuf;

use rro_adapters::{JsonSettingsStore, LatencyCalibration};
use rro_core::ports::SettingsStore;

fn store(nom: &str) -> JsonSettingsStore {
    let dossier = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("calibration");
    std::fs::create_dir_all(&dossier).unwrap();
    let chemin = dossier.join(format!("{nom}.json"));
    let _ = std::fs::remove_file(&chemin);
    JsonSettingsStore::new(chemin)
}

#[test]
fn sans_section_la_calibration_vaut_zero() {
    let store = store("absente");

    assert_eq!(
        LatencyCalibration::load(&store).unwrap(),
        LatencyCalibration::default()
    );
    assert_eq!(LatencyCalibration::default().audio_us, 0);
}

#[test]
fn la_calibration_enregistree_est_relue_sans_toucher_aux_autres_sections() {
    let mut store = store("aller-retour");
    store.save("wii", r#"{"side":"left"}"#).unwrap();
    let calibration = LatencyCalibration {
        audio_us: 32_000,
        video_us: -8_000,
    };

    calibration.save(&mut store).unwrap();

    assert_eq!(LatencyCalibration::load(&store).unwrap(), calibration);
    assert_eq!(
        store.load("wii").unwrap().as_deref(),
        Some(r#"{"side":"left"}"#)
    );
}

#[test]
fn une_section_invalide_est_refusee_en_la_nommant() {
    let mut store = store("invalide");
    store.save("calibration", r#"{"audio_us":"vite"}"#).unwrap();

    let erreur = LatencyCalibration::load(&store).unwrap_err();

    assert!(erreur.0.contains("calibration"), "{}", erreur.0);
}

#[test]
fn les_offsets_se_convertissent_en_frames() {
    let c = LatencyCalibration {
        audio_us: 10_000,
        video_us: -20_000,
    };

    assert_eq!(c.frames(), (480, -960));
}
