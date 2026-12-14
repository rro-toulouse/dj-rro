//! Seam : calibration de la platine Wii, chargée depuis les réglages et calculée à partir de
//! captures (PRD M3, CA-10, ticket #58). Les calculs sont testés sur les vraies captures de #57.

use std::path::PathBuf;

use rro_adapters::wii::{
    calibration, decode, parse_capture, CalibrationSource, CaptureRecord, RawTurntable, Side,
    WiiCalibration,
};
use rro_adapters::JsonSettingsStore;
use rro_core::ports::SettingsStore;

fn capture(nom: &str) -> Vec<CaptureRecord> {
    let chemin = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../tests/hardware/wii")
        .join(nom);
    parse_capture(&std::fs::read_to_string(chemin).unwrap()).unwrap()
}

fn decodes(nom: &str) -> Vec<RawTurntable> {
    capture(nom).iter().map(|r| decode(r.ext)).collect()
}

fn store(nom: &str) -> JsonSettingsStore {
    let dossier = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("wii-calibration");
    std::fs::create_dir_all(&dossier).unwrap();
    let chemin = dossier.join(nom);
    let _ = std::fs::remove_file(&chemin);
    JsonSettingsStore::new(chemin)
}

// --- Chargement et enregistrement ---

#[test]
fn sans_section_wii_la_calibration_par_defaut_est_signalee() {
    let (c, source) = WiiCalibration::load(&store("vide.json")).unwrap();
    assert_eq!(c, WiiCalibration::default());
    assert_eq!(source, CalibrationSource::Defaults);
}

#[test]
fn une_calibration_enregistree_se_relit() {
    let mut s = store("relue.json");
    let c = WiiCalibration {
        side: Side::Left,
        crossfader_min: 1,
        crossfader_max: 14,
        turns_per_tick: 0.004,
        report_rate_hz: Some(99.0),
    };
    c.save(&mut s).unwrap();
    assert_eq!(
        WiiCalibration::load(&s).unwrap(),
        (c, CalibrationSource::Stored)
    );
}

#[test]
fn une_section_wii_malformee_donne_une_erreur() {
    let mut s = store("malformee.json");
    s.save("wii", r#"{"side": 42}"#).unwrap();
    assert!(WiiCalibration::load(&s).is_err());
}

// --- Calculs, sur les vraies captures ---

#[test]
fn le_cote_de_montage_est_celui_de_la_platine_qui_tourne() {
    assert_eq!(
        calibration::detect_side(&decodes("platine-horaire.jsonl")),
        Some(Side::Right)
    );
    assert_eq!(calibration::detect_side(&decodes("crossfader.jsonl")), None);
}

#[test]
fn les_bornes_du_crossfader_sont_le_minimum_et_le_maximum_observes() {
    assert_eq!(
        calibration::crossfader_bounds(&decodes("crossfader.jsonl")),
        Some((0, 15))
    );
}

#[test]
fn la_cadence_des_rapports_est_d_environ_99_hz() {
    let hz = calibration::report_rate_hz(&capture("repos.jsonl")).unwrap();
    assert!((95.0..=103.0).contains(&hz), "{hz} Hz");
}

#[test]
fn les_debordements_de_la_platine_sont_corriges() {
    let ticks: Vec<i8> = decodes("platine-horaire.jsonl")
        .iter()
        .map(|r| r.right_platter)
        .collect();
    assert!(ticks.contains(&-30), "la capture contient le débordement");
    let corriges = calibration::unwrap_ticks(&ticks);
    assert!(
        corriges.iter().all(|&t| t > -10),
        "un tour horaire ne doit plus donner de forte valeur négative"
    );
    assert!(corriges.iter().sum::<i32>() > ticks.iter().map(|&t| i32::from(t)).sum::<i32>());
}

#[test]
fn turns_per_tick_vaut_le_nombre_de_tours_divise_par_les_ticks() {
    assert_eq!(calibration::turns_per_tick(5.0, 1_000), Some(0.005));
    assert_eq!(calibration::turns_per_tick(5.0, -1_000), Some(0.005));
    assert_eq!(calibration::turns_per_tick(5.0, 0), None);
}

#[test]
fn au_repos_aucun_bouton_n_est_vu_appuye() {
    assert!(calibration::idle_buttons_released(&decodes("repos.jsonl")));
    assert!(!calibration::idle_buttons_released(&decodes(
        "boutons.jsonl"
    )));
}

#[test]
fn les_ticks_d_un_cote_sont_la_somme_corrigee_de_sa_platine() {
    let rapports = decodes("platine-horaire.jsonl");
    let droite: Vec<i8> = rapports.iter().map(|r| r.right_platter).collect();
    assert_eq!(
        calibration::platter_ticks(&rapports, Side::Right),
        calibration::unwrap_ticks(&droite).iter().sum::<i32>()
    );
    assert_eq!(calibration::platter_ticks(&rapports, Side::Left), 0);
    assert_eq!(calibration::platter_ticks(&[], Side::Right), 0);
}
