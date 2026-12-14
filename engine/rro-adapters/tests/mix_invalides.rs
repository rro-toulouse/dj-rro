//! Seam : `NativeMixSource` + `SymphoniaDecoder` sur des Mixes invalides commités (PRD M1, CA-2).

use std::path::PathBuf;

use rro_adapters::{NativeMixSource, SymphoniaDecoder};
use rro_core::ports::{LoadError, MixSource};

fn mixes() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden/mixes")
}

/// Charge `invalides/<nom>` et renvoie le message de l'erreur `InvalidMix`.
fn message_de_refus(nom: &str) -> String {
    match NativeMixSource::new(SymphoniaDecoder).load(&mixes().join("invalides").join(nom), None) {
        Err(LoadError::InvalidMix(erreur)) => erreur.to_string(),
        Err(autre) => panic!("{nom} : attendu InvalidMix, obtenu {autre:?}"),
        Ok(_) => panic!("{nom} : chargé alors qu'il est invalide"),
    }
}

fn assert_contient(message: &str, attendus: &[&str]) {
    for attendu in attendus {
        assert!(
            message.contains(attendu),
            "« {attendu} » absent du message : {message}"
        );
    }
}

#[test]
fn un_stem_manquant_est_refuse_en_nommant_le_fichier() {
    assert_contient(
        &message_de_refus("stem-manquant"),
        &["red.flac", "manquant"],
    );
}

#[test]
fn un_stem_en_44_1_khz_est_refuse_sans_resampling() {
    assert_contient(
        &message_de_refus("stem-44k1"),
        &["blue.flac", "44100", "48000"],
    );
}

#[test]
fn un_stem_mono_est_refuse() {
    assert_contient(
        &message_de_refus("stem-mono"),
        &["red.flac", "1 canal", "stéréo"],
    );
}

#[test]
fn des_stems_de_durees_inegales_sont_refuses_avec_les_deux_durees() {
    // green.flac : 0,9 s ; blue.flac et red.flac : 1 s.
    assert_contient(
        &message_de_refus("durees-inegales"),
        &["green.flac", "43200", "blue.flac", "48000"],
    );
}

#[test]
fn les_champs_inconnus_de_mix_json_sont_ignores() {
    let source = mixes().join("sinus-3-lanes");
    let dossier = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("mix-champs-inconnus");
    std::fs::create_dir_all(&dossier).unwrap();
    for stem in ["green.flac", "blue.flac", "red.flac"] {
        std::fs::copy(source.join(stem), dossier.join(stem)).unwrap();
    }
    std::fs::write(
        dossier.join("mix.json"),
        r#"{"format": 1, "title": "T", "bpm": 120, "charteur": {"nom": "x"}}"#,
    )
    .unwrap();

    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&dossier, None)
        .expect("les champs inconnus ne doivent pas bloquer le chargement");
    assert_eq!(mix.frames(), 4 * 48_000);
}

#[test]
fn un_format_inconnu_est_refuse() {
    assert_contient(
        &message_de_refus("format-inconnu"),
        &["mix.json", "format 2"],
    );
}

#[test]
fn un_dossier_sans_mix_json_est_un_mix_incomplet() {
    let dossier = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("mix-sans-mix-json");
    std::fs::create_dir_all(&dossier).unwrap();
    let _ = std::fs::remove_file(dossier.join("mix.json"));

    assert_contient(
        &match NativeMixSource::new(SymphoniaDecoder).load(&dossier, None) {
            Err(LoadError::InvalidMix(erreur)) => erreur.to_string(),
            autre => panic!("attendu InvalidMix, obtenu {autre:?}"),
        },
        &["mix.json", "manquant"],
    );
}
