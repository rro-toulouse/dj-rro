//! Seam : `rro-cli judge-trace` (PRD M13, ticket 1). La trace d'une Partie scriptée est l'entrée
//! du Judge : ses Notes, puis toutes les 4096 frames la Song Position et les Engine Events.

use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use serde_json::{json, Value};

fn golden() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden")
}

fn dossier_temporaire() -> PathBuf {
    let dossier = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("rro-cli-judge-trace");
    std::fs::create_dir_all(&dossier).unwrap();
    dossier
}

/// Écrit `script` dans un fichier temporaire et lance `judge-trace` sur `mix`.
fn judge_trace(nom: &str, mix: &Path, script: &Value, difficulty: &str) -> (Output, PathBuf) {
    let dossier = dossier_temporaire();
    let script_path = dossier.join(format!("{nom}.script.json"));
    std::fs::write(&script_path, script.to_string()).unwrap();
    let sortie = dossier.join(format!("{nom}.trace.json"));
    let _ = std::fs::remove_file(&sortie);
    let output = Command::new(env!("CARGO_BIN_EXE_rro-cli"))
        .arg("judge-trace")
        .arg(mix)
        .arg(&script_path)
        .args(["--difficulty", difficulty, "-o"])
        .arg(&sortie)
        .output()
        .expect("lancement de rro-cli");
    (output, sortie)
}

fn lire(chemin: &Path) -> Value {
    serde_json::from_str(&std::fs::read_to_string(chemin).expect("lecture de la trace"))
        .expect("trace en JSON")
}

fn stderr(output: &Output) -> String {
    String::from_utf8_lossy(&output.stderr).into_owned()
}

/// Pré-roll par défaut du moteur : la Song Position démarre à −2 s.
const PREROLL: i64 = 2 * 48_000;

#[test]
fn la_trace_d_un_script_minimal_a_les_notes_puis_un_tick_toutes_les_4096_frames() {
    let script = json!([
        {"at": 0, "cmd": "play"},
        {"at": 0, "cmd": "input", "crossfader": -1.0},
        {"at": 8192, "cmd": "euphoria", "on": true},
        {"at": 12288, "cmd": "seek", "arg_us": 15_900_000}
    ]);
    let (output, sortie) = judge_trace("minimal", &golden().join("mixes/chart"), &script, "expert");
    assert!(output.status.success(), "{}", stderr(&output));
    let trace = lire(&sortie);

    assert_eq!(trace["format"], 1);
    assert_eq!(trace["difficulty"], "expert");
    assert_eq!(trace["block_frames"], 128);
    assert_eq!(trace["tick_frames"], 4096);
    // Les Notes du Chart `expert` du Mix `chart` : quatre crossfades, dont aucun en centre forcé.
    assert_eq!(
        trace["notes"],
        json!([
            {"kind": "crossfade", "start": 96_000, "end": 96_000, "target": "green"},
            {"kind": "crossfade", "start": 192_000, "end": 192_000, "target": "blue"},
            {"kind": "crossfade", "start": 288_000, "end": 288_000, "target": "centre"},
            {"kind": "crossfade", "start": 480_000, "end": 480_000, "target": "blue"}
        ])
    );

    let ticks = trace["ticks"].as_array().expect("ticks");
    for (i, tick) in ticks.iter().enumerate() {
        assert_eq!(tick["clock"], json!(4096 * (i as i64 + 1)), "tick {i}");
    }
    assert_eq!(ticks[0]["position"], json!(-PREROLL + 4096));
    assert!(
        ticks[0]["events"]
            .as_array()
            .unwrap()
            .contains(&json!({"kind": "crossfader_zone", "position": -PREROLL, "zone": "green"})),
        "{}",
        ticks[0]
    );
    // La commande d'Euphoria du script est appliquée au début du troisième tick.
    for (i, tick) in ticks.iter().enumerate() {
        let attendu = if i == 2 {
            json!([{"kind": "set_euphoria", "on": true}])
        } else {
            json!([])
        };
        assert_eq!(tick["applied"], attendu, "tick {i}");
    }
    // La Partie va jusqu'à la fin du Mix.
    let dernier = ticks.last().unwrap();
    assert!(
        dernier["events"]
            .as_array()
            .unwrap()
            .iter()
            .any(|e| e["kind"] == "mix_ended"),
        "{dernier}"
    );
}

#[test]
fn une_commande_d_euphoria_ou_de_rewind_hors_d_un_debut_de_tick_est_refusee() {
    // GameSession applique les commandes du Judge entre deux ticks : le script doit faire pareil.
    for commande in [
        json!({"at": 8000, "cmd": "euphoria", "on": true}),
        json!({"at": 4097, "cmd": "rewind"}),
    ] {
        let script = json!([{"at": 0, "cmd": "play"}, commande]);
        let (output, _) = judge_trace(
            "desaligne",
            &golden().join("mixes/chart"),
            &script,
            "expert",
        );
        assert!(!output.status.success());
        let erreur = stderr(&output);
        assert!(erreur.contains("4096"), "{erreur}");
    }
}

#[test]
fn judge_trace_sans_difficulte_affiche_l_usage() {
    let output = Command::new(env!("CARGO_BIN_EXE_rro-cli"))
        .args([
            "judge-trace",
            "un-mix",
            "un-script.json",
            "-o",
            "trace.json",
        ])
        .output()
        .expect("lancement de rro-cli");
    assert!(!output.status.success());
    assert!(
        stderr(&output).contains("judge-trace <mix> <script> --difficulty"),
        "{}",
        stderr(&output)
    );
}

/// Les 6 Parties scriptées des traces golden du Judge (`engine/tests/golden/judge/README.md`).
const PARTIES: [&str; 6] = [
    "taps",
    "tenue",
    "scratch",
    "crossfade",
    "euphoria",
    "rewind",
];

/// Les traces commitées sont celles que `judge-trace` écrit aujourd'hui. Régénérer :
/// `RRO_UPDATE_GOLDEN=1 cargo nextest run -p rro-cli`, puis voir le README pour les sorties attendues.
#[test]
fn les_traces_golden_du_judge_sont_a_jour() {
    let mut ecarts = Vec::new();
    for partie in PARTIES {
        for difficulty in ["easy", "expert"] {
            let dossier = golden().join("judge").join(partie);
            let script: Value = serde_json::from_str(
                &std::fs::read_to_string(dossier.join("script.json")).expect("script.json"),
            )
            .expect("script en JSON");
            let (output, sortie) = judge_trace(
                &format!("{partie}-{difficulty}"),
                &golden().join("mixes/judge").join(partie),
                &script,
                difficulty,
            );
            assert!(
                output.status.success(),
                "{partie} {difficulty} : {}",
                stderr(&output)
            );
            let ecrite = std::fs::read_to_string(&sortie).unwrap();
            let commitee = dossier.join(format!("trace_{difficulty}.json"));
            if std::env::var_os("RRO_UPDATE_GOLDEN").is_some() {
                std::fs::write(&commitee, &ecrite).unwrap();
            } else if std::fs::read_to_string(&commitee).ok().as_deref() != Some(ecrite.as_str()) {
                ecarts.push(commitee.display().to_string());
            }
        }
    }
    assert!(
        ecarts.is_empty(),
        "traces à régénérer (RRO_UPDATE_GOLDEN=1) : {ecarts:?}"
    );
}
