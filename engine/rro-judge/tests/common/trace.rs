//! Lecture des golden du Judge (`engine/tests/golden/judge/`) : les Notes et les Engine Events
//! d'une trace. Partagé par les tests de `rro-judge` et de `rro-page` (`#[path]`).

#![allow(dead_code)]

use std::path::{Path, PathBuf};

use rro_core::{
    CrossfadeTarget, CrossfaderZone, EffectKind, EngineEvent, EngineEventKind, Lane, PlatterMotion,
    ScratchDirection, ZoneKind,
};
use rro_judge::{Note, NoteKind};
use serde_json::Value;

pub const DIFFICULTES: [&str; 2] = ["easy", "expert"];

pub fn racine() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden/judge")
}

pub fn parties() -> Vec<String> {
    let mut parties: Vec<String> = std::fs::read_dir(racine())
        .expect("engine/tests/golden/judge")
        .map(|e| e.unwrap())
        .filter(|e| e.file_type().unwrap().is_dir())
        .map(|e| e.file_name().into_string().unwrap())
        .collect();
    parties.sort();
    parties
}

pub fn lire_json(chemin: &Path) -> Value {
    let texte = std::fs::read_to_string(chemin)
        .unwrap_or_else(|e| panic!("lecture de {}: {e}", chemin.display()));
    serde_json::from_str(&texte).unwrap_or_else(|e| panic!("{} : {e}", chemin.display()))
}

pub fn texte(v: &Value, champ: &str) -> String {
    v[champ]
        .as_str()
        .unwrap_or_else(|| panic!("`{champ}` absent ou pas une chaîne : {v}"))
        .to_owned()
}

pub fn entier(v: &Value, champ: &str) -> i64 {
    v[champ]
        .as_i64()
        .unwrap_or_else(|| panic!("`{champ}` absent ou pas un entier : {v}"))
}

pub fn lane(nom: &str) -> Lane {
    match nom {
        "green" => Lane::Green,
        "blue" => Lane::Blue,
        "red" => Lane::Red,
        _ => panic!("Lane inconnue : {nom}"),
    }
}

pub fn cible(nom: &str) -> CrossfadeTarget {
    match nom {
        "green" => CrossfadeTarget::Green,
        "centre" => CrossfadeTarget::Centre,
        "blue" => CrossfadeTarget::Blue,
        _ => panic!("cible inconnue : {nom}"),
    }
}

pub fn zone_du_crossfader(nom: &str) -> CrossfaderZone {
    match nom {
        "green" => CrossfaderZone::Green,
        "centre" => CrossfaderZone::Centre,
        "blue" => CrossfaderZone::Blue,
        _ => panic!("zone du Crossfader inconnue : {nom}"),
    }
}

/// Les Notes que voit le Judge, dans l'ordre de la trace.
pub fn notes(trace: &Value) -> Vec<Note> {
    trace["notes"]
        .as_array()
        .expect("notes")
        .iter()
        .map(|n| {
            let kind = match texte(n, "kind").as_str() {
                "crossfade" => NoteKind::Crossfade(cible(&texte(n, "target"))),
                "spike" => NoteKind::Spike(cible(&texte(n, "target"))),
                "freestyle" => NoteKind::FreestyleCue(cible(&texte(n, "target"))),
                "tap" => NoteKind::Tap(lane(&texte(n, "lane"))),
                "scratch" => NoteKind::Scratch {
                    lane: lane(&texte(n, "lane")),
                    direction: match texte(n, "direction").as_str() {
                        "up" => ScratchDirection::Up,
                        "down" => ScratchDirection::Down,
                        "any" => ScratchDirection::Any,
                        d => panic!("direction inconnue : {d}"),
                    },
                },
                k => panic!("Note inconnue : {k}"),
            };
            Note {
                kind,
                start: entier(n, "start"),
                end: entier(n, "end"),
            }
        })
        .collect()
}

pub fn zone_kind(e: &Value) -> ZoneKind {
    match texte(e, "zone").as_str() {
        "scratch" => ZoneKind::Scratch,
        "forced_centre" => ZoneKind::ForcedCentre,
        "euphoria" => ZoneKind::Euphoria,
        "freestyle_crossfade" => ZoneKind::FreestyleCrossfade,
        "sample" => ZoneKind::Sample(entier(e, "sample") as u8),
        "effect" => ZoneKind::Effect {
            effect: match texte(e, "effect").as_str() {
                "filter" => EffectKind::Filter,
                "beat_roll" => EffectKind::BeatRoll,
                "delay" => EffectKind::Delay,
                f => panic!("effet inconnu : {f}"),
            },
            all: e["all"].as_bool().expect("all"),
        },
        z => panic!("Zone inconnue : {z}"),
    }
}

/// Un Engine Event de la trace.
pub fn event(e: &Value) -> EngineEvent {
    let kind = match texte(e, "kind").as_str() {
        "beat" => EngineEventKind::Beat,
        "section_start" => EngineEventKind::SectionStart(entier(e, "section") as u32),
        "zone_enter" => EngineEventKind::ZoneEnter {
            kind: zone_kind(e),
            lane: lane(&texte(e, "lane")),
        },
        "zone_exit" => EngineEventKind::ZoneExit {
            kind: zone_kind(e),
            lane: lane(&texte(e, "lane")),
        },
        "mix_ended" => EngineEventKind::MixEnded,
        "rewind_gesture" => EngineEventKind::RewindGesture,
        "euphoria_button" => EngineEventKind::EuphoriaButton(e["pressed"].as_bool().unwrap()),
        "rewind_done" => EngineEventKind::RewindDone(e["section"].as_u64().map(|s| s as u32)),
        "sample_triggered" => EngineEventKind::SampleTriggered(entier(e, "sample") as u8),
        "button_down" => EngineEventKind::ButtonDown(lane(&texte(e, "lane"))),
        "button_up" => EngineEventKind::ButtonUp(lane(&texte(e, "lane"))),
        "crossfader_zone" => EngineEventKind::CrossfaderZone(zone_du_crossfader(&texte(e, "zone"))),
        "scratch_motion" => EngineEventKind::ScratchMotion(match texte(e, "motion").as_str() {
            "still" => PlatterMotion::Still,
            "up" => PlatterMotion::Up,
            "down" => PlatterMotion::Down,
            m => panic!("sens de platine inconnu : {m}"),
        }),
        k => panic!("Engine Event inconnu : {k}"),
    };
    EngineEvent {
        kind,
        position: entier(e, "position"),
    }
}
