//! Seam : arguments de `rro-cli wii-calibrate` (PRD M3, ticket #58). Aucun de ces cas n'ouvre
//! la Wiimote : la calibration réelle est manuelle (CA-12).

use std::process::{Command, Output};

fn wii_calibrate(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_rro-cli"))
        .arg("wii-calibrate")
        .args(args)
        .output()
        .expect("lancement de rro-cli")
}

fn stderr(sortie: &Output) -> String {
    String::from_utf8_lossy(&sortie.stderr).into_owned()
}

#[test]
fn settings_sans_fichier_affiche_l_usage() {
    let sortie = wii_calibrate(&["--settings"]);
    assert!(!sortie.status.success());
    assert!(
        stderr(&sortie).contains("wii-calibrate [--settings <fichier.json>]"),
        "{}",
        stderr(&sortie)
    );
}

#[test]
fn une_option_inconnue_affiche_l_usage() {
    let sortie = wii_calibrate(&["--vite"]);
    assert!(!sortie.status.success());
    assert!(
        stderr(&sortie).contains("wii-calibrate"),
        "{}",
        stderr(&sortie)
    );
}
