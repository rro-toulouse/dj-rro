//! Seam : `load_mix` sur `MemoryMixFiles`, le chargement d'un Mix natif sans disque (PRD M12,
//! ticket 1). Le navigateur fournit les fichiers du Mix en octets et le PCM déjà décodé.

use rro_adapters::{load_mix, MemoryMixFiles};
use rro_core::ports::{DecodedAudio, LoadError};
use rro_core::Difficulty;

/// PCM stéréo à 48 kHz de `frames` frames, dont chaque échantillon vaut `valeur`.
fn stereo(frames: usize, valeur: f32) -> DecodedAudio {
    DecodedAudio {
        sample_rate: 48_000,
        channels: 2,
        samples: vec![valeur; frames * 2],
    }
}

/// Un Mix minimal valide : `mix.json` et trois Stems de 10 frames.
fn mix_minimal() -> MemoryMixFiles {
    let mut files = MemoryMixFiles::new();
    files.insert_file("mix.json", br#"{"format": 1}"#.to_vec());
    files.insert_audio("green.flac", stereo(10, 0.1));
    files.insert_audio("blue.flac", stereo(10, 0.2));
    files.insert_audio("red.flac", stereo(10, 0.3));
    files
}

#[test]
fn un_mix_en_memoire_se_charge_avec_ses_trois_stems() {
    let mix = load_mix(&mut mix_minimal(), None).expect("chargement");

    assert_eq!(mix.frames(), 10);
    assert_eq!(mix.green().samples(), &[0.1; 20]);
    assert_eq!(mix.blue().samples(), &[0.2; 20]);
    assert_eq!(mix.red().samples(), &[0.3; 20]);
}

/// Message de l'erreur `InvalidMix` du chargement de `files`.
fn message_de_refus(files: &mut MemoryMixFiles, difficulty: Option<Difficulty>) -> String {
    match load_mix(files, difficulty) {
        Err(LoadError::InvalidMix(erreur)) => erreur.to_string(),
        Err(autre) => panic!("attendu InvalidMix, obtenu {autre:?}"),
        Ok(_) => panic!("chargé alors qu'il est invalide"),
    }
}

#[test]
fn un_stem_absent_est_refuse_en_nommant_le_fichier() {
    let mut files = MemoryMixFiles::new();
    files.insert_file("mix.json", br#"{"format": 1}"#.to_vec());
    files.insert_audio("green.flac", stereo(10, 0.1));
    files.insert_audio("blue.flac", stereo(10, 0.2));

    assert_eq!(message_de_refus(&mut files, None), "red.flac manquant");
}

#[test]
fn un_mix_json_qui_n_est_pas_en_utf_8_est_refuse() {
    let mut files = mix_minimal();
    files.insert_file("mix.json", vec![0xFF, 0xFE, b'{', b'}']);

    assert_eq!(
        message_de_refus(&mut files, None),
        "mix.json n'est pas en UTF-8"
    );
}

/// Chart Expert d'un Mix de 1 s, avec une Zone du sample 1 de 0,2 s à 0,4 s.
const CHART_AVEC_SAMPLE: &[u8] = br#"{
  "format": 1,
  "markers": [ { "type": "tempo", "start_us": 0, "beat_us": 500000 } ],
  "zones": [ { "type": "sample", "lane": "red", "sample": 1, "start_us": 200000, "end_us": 400000 } ]
}"#;

/// Mix de 1 s, avec le Chart Expert de [`CHART_AVEC_SAMPLE`].
fn mix_avec_chart() -> MemoryMixFiles {
    let mut files = MemoryMixFiles::new();
    files.insert_file("mix.json", br#"{"format": 1}"#.to_vec());
    for (nom, valeur) in [("green.flac", 0.1), ("blue.flac", 0.2), ("red.flac", 0.3)] {
        files.insert_audio(nom, stereo(48_000, valeur));
    }
    files.insert_file("chart_expert.json", CHART_AVEC_SAMPLE.to_vec());
    files
}

#[test]
fn avec_une_difficulte_le_chart_et_les_samples_de_ses_zones_sont_charges() {
    let mut files = mix_avec_chart();
    files.insert_audio("samples/01.wav", stereo(4, 0.5));
    // Aucune Zone ne vise le sample 2 : il n'est pas chargé.
    files.insert_audio("samples/02.wav", stereo(4, 0.7));

    let mix = load_mix(&mut files, Some(Difficulty::Expert)).expect("chargement");

    assert_eq!(mix.timeline().zones().len(), 1);
    assert_eq!(mix.sample(1).expect("sample 1").samples(), &[0.5; 8]);
    assert!(mix.sample(2).is_none());
}

#[test]
fn un_sample_vise_par_une_zone_et_absent_est_refuse() {
    assert_eq!(
        message_de_refus(&mut mix_avec_chart(), Some(Difficulty::Expert)),
        "samples/01.wav manquant"
    );
}

#[test]
fn un_chart_absent_est_refuse_en_nommant_le_fichier() {
    assert_eq!(
        message_de_refus(&mut mix_minimal(), Some(Difficulty::Easy)),
        "chart_easy.json manquant"
    );
}

/// Mix minimal dont les Stems portent les noms `noms`, dans l'ordre green, blue, red.
fn mix_nomme(noms: [&str; 3]) -> MemoryMixFiles {
    let mut files = MemoryMixFiles::new();
    files.insert_file("mix.json", br#"{"format": 1}"#.to_vec());
    for (nom, valeur) in noms.into_iter().zip([0.1, 0.2, 0.3]) {
        files.insert_audio(nom, stereo(10, valeur));
    }
    files
}

#[test]
fn un_mix_en_opus_se_charge_comme_un_mix_en_flac() {
    let mix = load_mix(
        &mut mix_nomme(["green.opus", "blue.opus", "red.opus"]),
        None,
    )
    .expect("chargement");

    assert_eq!(mix.frames(), 10);
    assert_eq!(mix.blue().samples(), &[0.2; 20]);
}

#[test]
fn un_melange_de_codecs_est_refuse_au_chargement() {
    let message = message_de_refus(
        &mut mix_nomme(["green.flac", "blue.opus", "red.flac"]),
        None,
    );
    assert!(
        message.contains("blue.opus") && message.contains("même codec"),
        "{message}"
    );
}

#[test]
fn deux_fichiers_pour_une_lane_sont_refuses_au_chargement() {
    let mut files = mix_nomme(["green.flac", "blue.flac", "red.flac"]);
    files.insert_audio("red.opus", stereo(10, 0.3));
    let message = message_de_refus(&mut files, None);
    assert!(
        message.contains("red.flac") && message.contains("red.opus"),
        "{message}"
    );
}

/// Mix minimal dont les Stems, déjà décodés, sont donnés par Lane, avec `frames` frames chacun.
fn mix_par_lane(frames: [usize; 3]) -> MemoryMixFiles {
    use rro_core::Lane;
    let mut files = MemoryMixFiles::new();
    files.insert_file("mix.json", br#"{"format": 1}"#.to_vec());
    for ((lane, n), valeur) in [Lane::Green, Lane::Blue, Lane::Red]
        .into_iter()
        .zip(frames)
        .zip([0.1, 0.2, 0.3])
    {
        files.insert_stem(lane, stereo(n, valeur));
    }
    files
}

#[test]
fn des_stems_deja_decodes_se_donnent_par_lane() {
    let mix = load_mix(&mut mix_par_lane([10, 10, 10]), None).expect("chargement");

    assert_eq!(mix.red().samples(), &[0.3; 20]);
}

#[test]
fn des_stems_donnes_par_lane_ont_la_meme_duree() {
    let message = message_de_refus(&mut mix_par_lane([10, 10, 12]), None);
    assert!(
        message.contains("green") && message.contains("red") && message.contains("12"),
        "{message}"
    );
}
