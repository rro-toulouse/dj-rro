//! Golden du Judge par la façade (PRD M13, ticket 3) : chaque trace de
//! `engine/tests/golden/judge/` est rejouée par l'API C de `rro-page`, depuis les octets du Chart
//! de son Mix, avec ses Engine Events encodés comme le worklet les publie (`rro-web`). Les sorties
//! lues dans les tampons de la façade doivent être, tick par tick, celles du Judge C#.

mod common;
#[path = "../../rro-judge/tests/common/trace.rs"]
mod trace;

use common::{golden_dir, Facade, Sortie};
use rro_page::*;
use trace::{entier, event, lire_json, notes, parties, racine, texte, DIFFICULTES};

fn resultat_json(r: &ResultMessage) -> String {
    let kind = match r.kind {
        RESULT_PERFECT => "perfect",
        RESULT_GOOD => "good",
        RESULT_MISS => "miss",
        RESULT_STRAY => "stray",
        RESULT_HOLD_COMPLETE => "hold_complete",
        RESULT_HOLD_BROKEN => "hold_broken",
        k => panic!("résultat inconnu : {k}"),
    };
    format!(
        "{{\"kind\": \"{kind}\", \"note\": {}, \"position\": {}, \"offset\": {}}}",
        r.note, r.position, r.offset
    )
}

fn commande_json(c: &JudgeCommandMessage) -> String {
    match c.kind {
        CMD_EUPHORIA => format!("{{\"kind\": \"set_euphoria\", \"on\": {}}}", c.word != 0),
        CMD_REWIND => "{\"kind\": \"trigger_rewind\"}".to_owned(),
        k => panic!("commande inconnue : {k}"),
    }
}

fn liste<T>(elements: &[T], json: fn(&T) -> String) -> String {
    elements.iter().map(json).collect::<Vec<_>>().join(", ")
}

fn ligne(clock: i64, s: &Sortie) -> String {
    format!(
        "{{\"clock\": {clock}, \"results\": [{}], \"commands\": [{}], \"score\": {}, \
         \"streak\": {}, \"multiplier\": {}, \"euphoria_segments\": {}, \"rewind_charges\": {}}}",
        liste(&s.results, resultat_json),
        liste(&s.commands, commande_json),
        s.state.score,
        s.state.streak,
        s.state.multiplier,
        s.state.euphoria_segments,
        s.state.rewind_charges,
    )
}

fn verifier(partie: &str, difficulte: &str) {
    let trace = lire_json(
        &racine()
            .join(partie)
            .join(format!("trace_{difficulte}.json")),
    );
    let d = rro_core::Difficulty::from_name(difficulte).expect("Difficulté");
    let numero = rro_core::Difficulty::ALL
        .iter()
        .position(|&x| x == d)
        .unwrap() as u32
        + 1;
    let mut facade = Facade::new();
    facade
        .creer_depuis(&golden_dir().join("mixes/judge").join(partie), numero)
        .expect("création");

    // La façade juge les mêmes Notes que la trace, dans le même ordre : mêmes index.
    let attendues = notes(&trace);
    let vues: Vec<(i64, i64)> = facade
        .notes()
        .iter()
        .map(|n| (n.start as i64, n.end as i64))
        .collect();
    let trace_notes: Vec<(i64, i64)> = attendues.iter().map(|n| (n.start, n.end)).collect();
    assert_eq!(vues, trace_notes, "{partie} {difficulte} : Notes");

    let lignes: Vec<String> = trace["ticks"]
        .as_array()
        .expect("ticks")
        .iter()
        .map(|tick| {
            let events: Vec<rro_web::EventMessage> = tick["events"]
                .as_array()
                .unwrap()
                .iter()
                .map(|e| event(e).into())
                .collect();
            let sortie = facade.update(&events, entier(tick, "position") as f64);
            ligne(entier(tick, "clock"), &sortie)
        })
        .collect();
    let obtenues = format!(
        "{{\n  \"format\": 1,\n  \"ticks\": [\n    {}\n  ]\n}}\n",
        lignes.join(",\n    ")
    );

    let chemin = racine()
        .join(partie)
        .join(format!("expected_{difficulte}.json"));
    let attendu = std::fs::read_to_string(&chemin)
        .expect("sorties attendues")
        .replace("\r\n", "\n");
    let (attendu, obtenues): (Vec<_>, Vec<_>) = (
        attendu.split('\n').collect(),
        obtenues.split('\n').collect(),
    );
    for (i, (a, o)) in attendu.iter().zip(&obtenues).enumerate() {
        assert_eq!(o, a, "{}, ligne {}", chemin.display(), i + 1);
    }
    assert_eq!(
        obtenues.len(),
        attendu.len(),
        "{} : lignes",
        chemin.display()
    );
    assert_eq!(texte(&trace, "difficulty"), difficulte);
}

#[test]
fn chaque_golden_du_judge_passe_par_la_facade() {
    let parties = parties();
    assert_eq!(parties.len(), 6);
    for partie in &parties {
        for difficulte in DIFFICULTES {
            verifier(partie, difficulte);
        }
    }
}
