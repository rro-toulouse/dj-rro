//! Seam : `validate_mix` sur les octets bruts d'un Mix, comme à l'import dans le navigateur
//! (PRD M16, ticket 2, CA-7). Les en-têtes audio sont lus par `probe_audio`, sans décoder le PCM :
//! les règles sont celles du chargement (`load_mix`), avec les mêmes messages.

use std::fs;
use std::path::{Path, PathBuf};

use rro_adapters::{probe_audio, validate_mix, MemoryMixHeaders};
use rro_core::ports::LoadError;
use rro_core::Difficulty;

fn mixes() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden/mixes")
}

/// Les fichiers du dossier `dossier`, tels que la page les donne : le texte en octets, l'audio
/// sondé depuis ses octets.
fn depuis_le_disque(dossier: &Path) -> MemoryMixHeaders {
    let mut fichiers = MemoryMixHeaders::new();
    let mut ajouter = |nom: String, chemin: PathBuf| {
        let octets = fs::read(&chemin).unwrap();
        if [".flac", ".wav", ".opus"].iter().any(|e| nom.ends_with(e)) {
            fichiers.insert_audio(&nom, probe_audio(&nom, &octets));
        } else {
            fichiers.insert_file(&nom, octets);
        }
    };
    for entree in fs::read_dir(dossier).unwrap() {
        let entree = entree.unwrap();
        let nom = entree.file_name().into_string().unwrap();
        if entree.path().is_dir() {
            for sous in fs::read_dir(entree.path()).unwrap() {
                let sous = sous.unwrap();
                let sous_nom = sous.file_name().into_string().unwrap();
                ajouter(format!("{nom}/{sous_nom}"), sous.path());
            }
        } else {
            ajouter(nom, entree.path());
        }
    }
    fichiers
}

fn message_de_refus(nom: &str) -> String {
    match validate_mix(&mut depuis_le_disque(&mixes().join("invalides").join(nom))) {
        Err(LoadError::InvalidMix(erreur)) => erreur.to_string(),
        Err(autre) => panic!("{nom} : attendu InvalidMix, obtenu {autre:?}"),
        Ok(_) => panic!("{nom} : accepté alors qu'il est invalide"),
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
fn chaque_mix_invalide_est_refuse_avec_son_message() {
    let cas: &[(&str, &[&str])] = &[
        ("stem-manquant", &["red.flac", "manquant"]),
        ("stem-44k1", &["blue.flac", "44100", "48000"]),
        ("stem-mono", &["red.flac", "1 canal", "stéréo"]),
        (
            "durees-inegales",
            &["green.flac", "43200", "blue.flac", "48000"],
        ),
        ("format-inconnu", &["mix.json", "format 2"]),
        // Le premier Chart dans l'ordre des Difficultés : Beginner, Zone inversée.
        ("charts", &["chart_beginner.json", "zone 0", "start_us"]),
        // Hard vise un sample mono, avant Expert et son sample absent.
        ("samples", &["samples/01.wav", "stéréo"]),
        // PRD M17, CA-6 : les Stems en Opus suivent les mêmes règles, et un seul codec par Mix.
        ("opus-mono", &["red.opus", "1 canal", "stéréo"]),
        (
            "opus-durees-inegales",
            &["green.opus", "9600", "blue.opus", "4800"],
        ),
        (
            "codecs-melanges",
            &["green.flac", "blue.opus", "même codec"],
        ),
        ("stem-double", &["green.flac", "green.opus", "un seul"]),
    ];
    for (nom, attendus) in cas {
        assert_contient(&message_de_refus(nom), attendus);
    }
}

#[test]
fn un_sample_vise_mais_absent_est_refuse_en_nommant_le_fichier() {
    let mut fichiers = depuis_le_disque(&mixes().join("invalides/samples"));
    fichiers.remove("chart_hard.json");
    match validate_mix(&mut fichiers) {
        Err(LoadError::InvalidMix(message)) => {
            assert_contient(&message.to_string(), &["samples/05.wav", "manquant"])
        }
        autre => panic!("attendu InvalidMix, obtenu {autre:?}"),
    }
}

#[test]
fn sans_mix_json_le_mix_est_incomplet() {
    let mut fichiers = depuis_le_disque(&mixes().join("sinus-3-lanes"));
    fichiers.remove("mix.json");
    match validate_mix(&mut fichiers) {
        Err(LoadError::InvalidMix(message)) => {
            assert_contient(&message.to_string(), &["mix.json", "manquant"])
        }
        autre => panic!("attendu InvalidMix, obtenu {autre:?}"),
    }
}

#[test]
fn un_fichier_audio_illisible_est_refuse_en_le_nommant() {
    let mut fichiers = depuis_le_disque(&mixes().join("sinus-3-lanes"));
    fichiers.insert_audio("blue.flac", probe_audio("blue.flac", b"pas du FLAC"));
    match validate_mix(&mut fichiers) {
        Err(LoadError::InvalidMix(message)) => {
            assert_contient(&message.to_string(), &["blue.flac"])
        }
        autre => panic!("attendu InvalidMix, obtenu {autre:?}"),
    }
}

#[test]
fn chaque_golden_valide_est_accepte_avec_ses_difficultes() {
    use Difficulty::*;
    let cas: &[(&str, &[Difficulty])] = &[
        ("sinus-3-lanes", &[]),
        ("chart", &[Expert]),
        ("fx", &[Expert]),
        ("scratch", &[Expert]),
        ("judge/crossfade", &[Easy, Expert]),
        ("judge/euphoria", &[Easy, Expert]),
        ("judge/rewind", &[Easy, Expert]),
        ("judge/scratch", &[Easy, Expert]),
        ("judge/taps", &[Easy, Expert]),
        ("judge/tenue", &[Easy, Expert]),
        ("opus/sinus-3-lanes", &[]),
    ];
    for (nom, difficultes) in cas {
        let resume = validate_mix(&mut depuis_le_disque(&mixes().join(nom)))
            .unwrap_or_else(|e| panic!("{nom} refusé : {e:?}"));
        assert_eq!(&resume.difficulties, difficultes, "{nom}");
        assert!(resume.frames > 0, "{nom}");
    }
}

#[test]
fn les_frames_viennent_de_l_en_tete_sans_decodage() {
    let resume = validate_mix(&mut depuis_le_disque(&mixes().join("sinus-3-lanes"))).unwrap();
    assert_eq!(resume.frames, 4 * 48_000);
}

#[test]
fn un_mix_en_opus_a_la_duree_de_son_flac() {
    let opus = validate_mix(&mut depuis_le_disque(&mixes().join("opus/sinus-3-lanes"))).unwrap();
    assert_eq!(opus.frames, 4 * 48_000);
}
