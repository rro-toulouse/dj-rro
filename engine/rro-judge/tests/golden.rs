//! Golden du Judge (PRD M13, CA-2) : chaque trace de `engine/tests/golden/judge/` (les entrées du
//! Judge, écrites par `rro-cli judge-trace`) est rejouée dans `rro-judge`, sans moteur, et ses
//! sorties doivent être, tick par tick, celles du Judge C# (`expected_<difficulté>.json`).
//! Les sorties sont écrites au format exact de `JudgeGoldenTests` et comparées ligne à ligne.

#[path = "common/trace.rs"]
mod trace;

use rro_core::{Difficulty, EngineEvent};
use rro_judge::{Judge, JudgeCommand, JudgeConfig, JudgeResult, JudgeResultKind};
use serde_json::Value;
use trace::{entier, event, lire_json, notes, parties, racine, texte, DIFFICULTES};

fn resultat_json(r: &JudgeResult) -> String {
    let kind = match r.kind {
        JudgeResultKind::Perfect => "perfect",
        JudgeResultKind::Good => "good",
        JudgeResultKind::Miss => "miss",
        JudgeResultKind::Stray => "stray",
        JudgeResultKind::HoldComplete => "hold_complete",
        JudgeResultKind::HoldBroken => "hold_broken",
    };
    let note = r.note.map_or(-1, |i| i as i64);
    format!(
        "{{\"kind\": \"{kind}\", \"note\": {note}, \"position\": {}, \"offset\": {}}}",
        r.position, r.offset
    )
}

fn commande_json(c: &JudgeCommand) -> String {
    match c {
        JudgeCommand::SetEuphoria(on) => format!("{{\"kind\": \"set_euphoria\", \"on\": {on}}}"),
        JudgeCommand::TriggerRewind => "{\"kind\": \"trigger_rewind\"}".to_owned(),
    }
}

fn liste<T>(elements: &[T], json: fn(&T) -> String) -> String {
    elements.iter().map(json).collect::<Vec<_>>().join(", ")
}

/// Joue la trace au Judge, tick par tick : `update`, puis `take_commands`. Rend les sorties au
/// format de `JudgeGoldenTests`, un tick par ligne.
fn jouer(trace: &Value) -> String {
    let difficulte = Difficulty::from_name(&texte(trace, "difficulty")).expect("Difficulté");
    let mut judge = Judge::new(notes(trace), JudgeConfig::for_difficulty(difficulte));
    let lignes: Vec<String> = trace["ticks"]
        .as_array()
        .expect("ticks")
        .iter()
        .map(|tick| {
            let events: Vec<EngineEvent> = tick["events"]
                .as_array()
                .unwrap()
                .iter()
                .map(event)
                .collect();
            let resultats = judge.update(&events, entier(tick, "position"));
            let commandes = judge.take_commands();
            format!(
                "{{\"clock\": {}, \"results\": [{}], \"commands\": [{}], \"score\": {}, \
                 \"streak\": {}, \"multiplier\": {}, \"euphoria_segments\": {}, \
                 \"rewind_charges\": {}}}",
                entier(tick, "clock"),
                liste(&resultats, resultat_json),
                liste(&commandes, commande_json),
                judge.score(),
                judge.streak(),
                judge.multiplier(),
                judge.euphoria_segments(),
                judge.rewind_charges(),
            )
        })
        .collect();
    format!(
        "{{\n  \"format\": 1,\n  \"ticks\": [\n    {}\n  ]\n}}\n",
        lignes.join(",\n    ")
    )
}

/// Compare les sorties de `rro-judge` à celles du Judge C#, ligne à ligne : l'erreur donne le
/// premier tick qui diffère.
fn verifier(partie: &str, difficulte: &str) {
    let dossier = racine().join(partie);
    let trace = lire_json(&dossier.join(format!("trace_{difficulte}.json")));
    assert_eq!(texte(&trace, "difficulty"), difficulte);
    let chemin = dossier.join(format!("expected_{difficulte}.json"));
    let attendues = std::fs::read_to_string(&chemin)
        .unwrap_or_else(|e| panic!("lecture de {}: {e}", chemin.display()))
        .replace("\r\n", "\n");

    let obtenues = jouer(&trace);

    let (attendues, obtenues): (Vec<_>, Vec<_>) = (
        attendues.split('\n').collect(),
        obtenues.split('\n').collect(),
    );
    for (i, (a, o)) in attendues.iter().zip(&obtenues).enumerate() {
        assert_eq!(o, a, "{}, ligne {}", chemin.display(), i + 1);
    }
    assert_eq!(
        obtenues.len(),
        attendues.len(),
        "{} : nombre de lignes",
        chemin.display()
    );
}

macro_rules! golden {
    ($($nom:ident: $partie:literal $difficulte:literal,)*) => {
        $(
            #[test]
            fn $nom() {
                verifier($partie, $difficulte);
            }
        )*

        /// Chaque couple (Partie, Difficulté) du dossier a son test ci-dessus.
        #[test]
        fn chaque_golden_du_dossier_est_teste() {
            let testes: Vec<(&str, &str)> = vec![$(($partie, $difficulte)),*];
            let presents: Vec<(String, &str)> = parties()
                .into_iter()
                .flat_map(|p| DIFFICULTES.map(|d| (p.clone(), d)))
                .collect();
            assert_eq!(presents.len(), 12, "6 Parties en Easy et en Expert");
            for (partie, difficulte) in &presents {
                assert!(
                    testes.contains(&(partie.as_str(), *difficulte)),
                    "golden {partie} {difficulte} sans test"
                );
            }
        }
    };
}

golden! {
    golden_crossfade_easy: "crossfade" "easy",
    golden_crossfade_expert: "crossfade" "expert",
    golden_euphoria_easy: "euphoria" "easy",
    golden_euphoria_expert: "euphoria" "expert",
    golden_rewind_easy: "rewind" "easy",
    golden_rewind_expert: "rewind" "expert",
    golden_scratch_easy: "scratch" "easy",
    golden_scratch_expert: "scratch" "expert",
    golden_taps_easy: "taps" "easy",
    golden_taps_expert: "taps" "expert",
    golden_tenue_easy: "tenue" "easy",
    golden_tenue_expert: "tenue" "expert",
}
