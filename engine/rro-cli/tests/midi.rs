//! Seam : arguments de `rro-cli midi-learn`, `midi-list` et `play --midi` (PRD M7b, #160).
//! Aucun de ces cas n'ouvre de port MIDI ni la sortie audio : l'apprentissage lui-même est testé
//! avec un transport factice (`src/midi.rs`).

use std::path::PathBuf;
use std::process::{Command, Output};

fn rro(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_rro-cli"))
        .args(args)
        .output()
        .expect("lancement de rro-cli")
}

fn stderr(sortie: &Output) -> String {
    String::from_utf8_lossy(&sortie.stderr).into_owned()
}

/// Écrit `contenu` dans un fichier temporaire propre au test.
fn fichier(nom: &str, contenu: &str) -> PathBuf {
    let chemin = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(nom);
    std::fs::write(&chemin, contenu).unwrap();
    chemin
}

#[test]
fn midi_learn_sans_port_affiche_l_usage() {
    for args in [
        &["midi-learn"][..],
        &["midi-learn", "--port"][..],
        &["midi-learn", "-o", "m.json"][..],
        &["midi-learn", "--port", "x", "--bavard"][..],
    ] {
        let sortie = rro(args);
        assert!(!sortie.status.success());
        let erreur = stderr(&sortie);
        assert!(
            erreur.contains("midi-learn --port <port> [-o <mapping.json>]"),
            "{args:?} : {erreur}"
        );
    }
}

#[test]
fn midi_learn_refuse_une_attente_invalide_en_citant_l_option() {
    for valeur in ["0", "-1", "longtemps"] {
        let sortie = rro(&["midi-learn", "--port", "x", "--attente", valeur]);
        assert!(!sortie.status.success());
        let erreur = stderr(&sortie);
        assert!(
            erreur.contains("--attente") && erreur.contains(valeur),
            "{valeur} : {erreur}"
        );
    }
}

#[test]
fn midi_list_n_accepte_aucun_argument() {
    let sortie = rro(&["midi-list", "--bavard"]);
    assert!(!sortie.status.success());
    assert!(stderr(&sortie).contains("usage : rro-cli midi-list"));
}

#[test]
fn l_usage_general_cite_les_commandes_midi() {
    let erreur = stderr(&rro(&[]));
    for attendu in ["midi-list", "midi-learn --port <port>", "[--midi <port>"] {
        assert!(erreur.contains(attendu), "« {attendu} » absent : {erreur}");
    }
}

#[test]
fn play_midi_est_accepte_et_un_mix_absent_echoue_avant_d_ouvrir_le_port() {
    let mapping = fichier(
        "valide.json",
        r#"{ "buttons": { "green": { "note": 36 } } }"#,
    );
    let mapping = mapping.to_str().unwrap();
    for args in [
        &["play", "mix-inexistant", "--midi", "Mixette"][..],
        &[
            "play",
            "mix-inexistant",
            "--midi",
            "Mixette",
            "--midi-mapping",
            mapping,
        ][..],
        &[
            "play",
            "mix-inexistant",
            "--midi-mapping",
            mapping,
            "--wii",
            "--midi",
            "Mixette",
        ][..],
    ] {
        let sortie = rro(args);
        assert!(!sortie.status.success());
        let erreur = stderr(&sortie);
        assert!(erreur.contains("mix-inexistant"), "{args:?} : {erreur}");
        assert!(!erreur.contains("usage"), "{args:?} : {erreur}");
        assert!(!erreur.contains("port MIDI"), "{args:?} : {erreur}");
    }
}

#[test]
fn play_midi_sans_port_affiche_l_usage() {
    let sortie = rro(&["play", "un-mix", "--midi"]);
    assert!(!sortie.status.success());
    let erreur = stderr(&sortie);
    assert!(
        erreur.contains("[--midi <port> [--midi-mapping <fichier>]]"),
        "{erreur}"
    );
}

#[test]
fn midi_mapping_sans_midi_est_refuse() {
    let mapping = fichier("seul.json", r#"{ "buttons": { "green": { "note": 36 } } }"#);
    let sortie = rro(&[
        "play",
        "mix-inexistant",
        "--midi-mapping",
        mapping.to_str().unwrap(),
    ]);
    assert!(!sortie.status.success());
    let erreur = stderr(&sortie);
    assert!(
        erreur.contains("--midi-mapping") && erreur.contains("--midi <port>"),
        "{erreur}"
    );
}

#[test]
fn un_mapping_invalide_est_refuse_en_nommant_le_champ_avant_le_mix() {
    let mapping = fichier(
        "invalide.json",
        r#"{ "jog": { "cc": 22, "encoding": "offset_64", "steps_per_turn": 0 } }"#,
    );
    let sortie = rro(&[
        "play",
        "mix-inexistant",
        "--midi",
        "Mixette",
        "--midi-mapping",
        mapping.to_str().unwrap(),
    ]);
    assert!(!sortie.status.success());
    let erreur = stderr(&sortie);
    assert!(erreur.contains("jog.steps_per_turn"), "{erreur}");
    assert!(!erreur.contains("mix-inexistant"), "{erreur}");
}

#[test]
fn un_mapping_absent_est_refuse_en_nommant_le_fichier() {
    let sortie = rro(&[
        "play",
        "mix-inexistant",
        "--midi",
        "Mixette",
        "--midi-mapping",
        "mapping-absent.json",
    ]);
    assert!(!sortie.status.success());
    assert!(
        stderr(&sortie).contains("mapping-absent.json"),
        "{}",
        stderr(&sortie)
    );
}

#[test]
fn l_exemple_de_la_doc_midi_est_un_mapping_valide() {
    let doc = include_str!("../../../docs/hardware/midi.md").replace("\r\n", "\n");
    let debut = doc.find("```json\n").expect("bloc JSON dans la doc") + "```json\n".len();
    let fin = debut + doc[debut..].find("```").unwrap();
    let mapping = fichier("exemple-doc.json", &doc[debut..fin]);
    // Le mapping est lu avant le Mix : un mapping valide laisse échouer le Mix absent.
    let sortie = rro(&[
        "play",
        "mix-inexistant",
        "--midi",
        "Mixette",
        "--midi-mapping",
        mapping.to_str().unwrap(),
    ]);
    let erreur = stderr(&sortie);
    assert!(
        erreur.contains("mix-inexistant") && !erreur.contains("mapping MIDI invalide"),
        "{erreur}"
    );
}
