//! Seam : arguments de `rro-cli wii-dump` (PRD M3, ticket #57). Aucun de ces cas n'ouvre la
//! Wiimote : l'affichage réel est manuel (CA-11).

use std::process::{Command, Output};

fn wii_dump(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_rro-cli"))
        .arg("wii-dump")
        .args(args)
        .output()
        .expect("lancement de rro-cli")
}

fn stderr(sortie: &Output) -> String {
    String::from_utf8_lossy(&sortie.stderr).into_owned()
}

#[test]
fn une_duree_qui_n_est_pas_un_nombre_est_refusee() {
    let sortie = wii_dump(&["--duration", "abc"]);
    assert!(!sortie.status.success());
    let erreur = stderr(&sortie);
    assert!(
        erreur.contains("--duration") && erreur.contains("abc"),
        "{erreur}"
    );
}

#[test]
fn une_option_inconnue_affiche_l_usage() {
    let sortie = wii_dump(&["--bavard"]);
    assert!(!sortie.status.success());
    assert!(
        stderr(&sortie).contains("wii-dump [--record <fichier.jsonl>] [--duration <s>]"),
        "{}",
        stderr(&sortie)
    );
}

#[test]
fn record_sans_fichier_affiche_l_usage() {
    let sortie = wii_dump(&["--record"]);
    assert!(!sortie.status.success());
    assert!(stderr(&sortie).contains("wii-dump"), "{}", stderr(&sortie));
}
