//! Trace du Judge (PRD M13, ticket 1) : ce que voit le Judge pendant une Partie scriptée.
//!
//! La Partie est rendue hors temps réel avec le vrai moteur, en blocs de 128 frames, comme le fait
//! `GameSession` hors ligne. La trace donne les Notes que voit le Judge (celles de
//! `GameChart.From` : un crossfade ou un spike qui commence dans une Zone de centre forcé n'est
//! pas jugé), puis, toutes les 4096 frames, un tick : l'Output Clock, la Song Position et les
//! Engine Events publiés pendant le tick.
//!
//! Les commandes `euphoria` et `rewind` du script tiennent lieu des commandes du Judge, que
//! `GameSession` applique au moteur entre deux ticks : elles doivent tomber au début d'un tick, et
//! la trace les note dans le tick où elles s'appliquent (`applied`).
//!
//! Format (`format` 1), une Note ou un tick par ligne :
//!
//! ```json
//! { "format": 1, "difficulty": "expert", "block_frames": 128, "tick_frames": 4096,
//!   "notes": [ {"kind": "tap", "start": 96000, "end": 96000, "lane": "green"} ],
//!   "ticks": [ {"clock": 4096, "position": -91904,
//!               "events": [ {"kind": "button_down", "position": -96000, "lane": "green"} ],
//!               "applied": [ {"kind": "set_euphoria", "on": true} ]} ] }
//! ```

use rro_adapters::Script;
use rro_core::{
    channel_with_effects, Command, CrossfadeTarget, CrossfaderZone, Difficulty, EffectKind,
    EngineEvent, EngineEventKind, Lane, Mix, PlatterMotion, PlayNoteKind, RendererConfig,
    ScratchDirection, Timeline, TransportState, ZoneKind, CHANNELS,
};
use serde_json::{json, Value};

/// Taille des blocs rendus, celle de `GameSession` hors ligne.
pub const BLOCK_FRAMES: usize = 128;
/// Frames rendues entre deux appels du Judge.
pub const TICK_FRAMES: usize = 4096;

/// Rend la Partie `script` du Mix `mix` (chargé avec le Chart de `difficulty`) et renvoie sa
/// trace en JSON. Échoue si la Partie n'est pas finie après `max_frames` frames, si une commande
/// `euphoria` ou `rewind` ne tombe pas au début d'un tick, ou si des Engine Events sont perdus.
pub fn tracer(
    mix: Mix,
    difficulty: Difficulty,
    script: &Script,
    max_frames: usize,
) -> Result<String, String> {
    for (index, scheduled) in script.commands().iter().enumerate() {
        if commande_du_judge(&scheduled.command).is_some()
            && scheduled.at.rem_euclid(TICK_FRAMES as i64) != 0
        {
            return Err(format!(
                "commande {index} (at = {}) : euphoria et rewind tiennent lieu des commandes du \
                 Judge, appliquées entre deux ticks : at doit être un multiple de {TICK_FRAMES}",
                scheduled.at
            ));
        }
    }
    let notes = notes_du_judge(mix.timeline());
    let (mut controller, mut renderer) =
        channel_with_effects(RendererConfig::default(), rro_adapters::effects::bank());
    renderer.load(mix);

    let mut block = vec![0.0f32; BLOCK_FRAMES * CHANNELS];
    let mut pending = script.commands().iter().peekable();
    let mut ticks = Vec::new();
    loop {
        let mut applied = Vec::new();
        for _ in 0..TICK_FRAMES / BLOCK_FRAMES {
            let clock = renderer.snapshot().output_clock_frames;
            while let Some(scheduled) = pending.next_if(|s| s.at <= clock) {
                applied.extend(commande_du_judge(&scheduled.command));
                renderer.apply(scheduled.command);
            }
            renderer.render(&mut block);
        }
        let snapshot = renderer.snapshot();
        if snapshot.events_dropped > 0 {
            return Err(format!(
                "{} Engine Events perdus : la trace serait incomplète",
                snapshot.events_dropped
            ));
        }
        let events: Vec<String> = controller.events().map(event_json).collect();
        ticks.push(format!(
            "{{\"clock\": {}, \"position\": {}, \"events\": {}, \"applied\": {}}}",
            snapshot.output_clock_frames,
            snapshot.song_position_frames,
            tableau(&events),
            tableau(&applied),
        ));
        if pending.peek().is_none() && snapshot.state == TransportState::Ended {
            break;
        }
        if snapshot.output_clock_frames as usize >= max_frames {
            return Err(format!("Partie non finie après {max_frames} frames"));
        }
    }

    let liste = |valeurs: &[String]| {
        if valeurs.is_empty() {
            "[]".to_string()
        } else {
            format!("[\n    {}\n  ]", valeurs.join(",\n    "))
        }
    };
    Ok(format!(
        "{{\n  \"format\": 1,\n  \"difficulty\": \"{}\",\n  \"block_frames\": {BLOCK_FRAMES},\n  \
         \"tick_frames\": {TICK_FRAMES},\n  \"notes\": {},\n  \"ticks\": {}\n}}\n",
        difficulty.name(),
        liste(&notes),
        liste(&ticks),
    ))
}

/// La commande du Judge que remplace une commande du script, sous sa forme de trace.
fn commande_du_judge(command: &Command) -> Option<String> {
    match command {
        Command::SetEuphoria(on) => {
            Some(objet(&[("kind", json!("set_euphoria")), ("on", json!(on))]))
        }
        Command::TriggerRewind => Some(objet(&[("kind", json!("trigger_rewind"))])),
        _ => None,
    }
}

/// Objet JSON aux champs dans l'ordre donné (sans `preserve_order`, `serde_json` les trie) ; les
/// valeurs sont des scalaires.
fn objet(champs: &[(&str, Value)]) -> String {
    let champs: Vec<String> = champs
        .iter()
        .map(|(nom, valeur)| format!("{}: {valeur}", json!(nom)))
        .collect();
    format!("{{{}}}", champs.join(", "))
}

/// Tableau JSON d'éléments déjà écrits.
fn tableau(elements: &[String]) -> String {
    format!("[{}]", elements.join(", "))
}

/// Les Notes que voit le Judge : crossfades et Notes de jeu triés par début (les crossfades
/// d'abord à début égal), sans les crossfades et spikes qui commencent dans une Zone de centre
/// forcé (comme `rro_judge::playable_notes`).
pub fn notes_du_judge(timeline: &Timeline) -> Vec<String> {
    let centre_force = |position: i64| {
        timeline
            .zones()
            .iter()
            .any(|z| z.kind == ZoneKind::ForcedCentre && z.contains(position))
    };
    let mut notes: Vec<(i64, String)> = timeline
        .crossfade_notes()
        .iter()
        .filter(|n| !centre_force(n.start))
        .map(|n| {
            let note = objet(&[
                ("kind", json!("crossfade")),
                ("start", json!(n.start)),
                ("end", json!(n.start)),
                ("target", json!(cible(n.target))),
            ]);
            (n.start, note)
        })
        .collect();
    for n in timeline.play_notes() {
        let mut champs = vec![
            ("start", json!(n.start)),
            ("end", json!(n.end.unwrap_or(n.start))),
        ];
        let kind = match n.kind {
            PlayNoteKind::Tap(lane) => {
                champs.push(("lane", json!(nom_lane(lane))));
                "tap"
            }
            PlayNoteKind::Scratch { lane, direction } => {
                champs.push(("lane", json!(nom_lane(lane))));
                champs.push((
                    "direction",
                    json!(match direction {
                        ScratchDirection::Up => "up",
                        ScratchDirection::Down => "down",
                        ScratchDirection::Any => "any",
                    }),
                ));
                "scratch"
            }
            PlayNoteKind::Spike(target) => {
                if centre_force(n.start) {
                    continue;
                }
                champs.push(("target", json!(cible(target))));
                "spike"
            }
            PlayNoteKind::FreestyleCue(target) => {
                champs.push(("target", json!(cible(target))));
                "freestyle"
            }
        };
        champs.insert(0, ("kind", json!(kind)));
        notes.push((n.start, objet(&champs)));
    }
    // Tri stable : à début égal, les crossfades (ajoutés d'abord) restent devant.
    notes.sort_by_key(|(start, _)| *start);
    notes.into_iter().map(|(_, note)| note).collect()
}

fn event_json(event: EngineEvent) -> String {
    let mut champs = vec![("position", json!(event.position))];
    let kind = match event.kind {
        EngineEventKind::Beat => "beat",
        EngineEventKind::SectionStart(index) => {
            champs.push(("section", json!(index)));
            "section_start"
        }
        EngineEventKind::ZoneEnter { kind, lane } => {
            champs.extend(zone(kind, lane));
            "zone_enter"
        }
        EngineEventKind::ZoneExit { kind, lane } => {
            champs.extend(zone(kind, lane));
            "zone_exit"
        }
        EngineEventKind::MixEnded => "mix_ended",
        EngineEventKind::RewindGesture => "rewind_gesture",
        EngineEventKind::EuphoriaButton(pressed) => {
            champs.push(("pressed", json!(pressed)));
            "euphoria_button"
        }
        EngineEventKind::RewindDone(section) => {
            champs.push(("section", json!(section)));
            "rewind_done"
        }
        EngineEventKind::SampleTriggered(sample) => {
            champs.push(("sample", json!(sample)));
            "sample_triggered"
        }
        EngineEventKind::ButtonDown(lane) => {
            champs.push(("lane", json!(nom_lane(lane))));
            "button_down"
        }
        EngineEventKind::ButtonUp(lane) => {
            champs.push(("lane", json!(nom_lane(lane))));
            "button_up"
        }
        EngineEventKind::CrossfaderZone(zone) => {
            champs.push((
                "zone",
                json!(match zone {
                    CrossfaderZone::Green => "green",
                    CrossfaderZone::Centre => "centre",
                    CrossfaderZone::Blue => "blue",
                }),
            ));
            "crossfader_zone"
        }
        EngineEventKind::ScratchMotion(motion) => {
            champs.push((
                "motion",
                json!(match motion {
                    PlatterMotion::Still => "still",
                    PlatterMotion::Up => "up",
                    PlatterMotion::Down => "down",
                }),
            ));
            "scratch_motion"
        }
    };
    champs.insert(0, ("kind", json!(kind)));
    objet(&champs)
}

/// Champs d'un `zone_enter` ou `zone_exit` : type de Zone et Lane, puis l'effet ou le sample.
fn zone(kind: ZoneKind, lane: Lane) -> Vec<(&'static str, Value)> {
    let nom = match kind {
        ZoneKind::Scratch => "scratch",
        ZoneKind::ForcedCentre => "forced_centre",
        ZoneKind::Euphoria => "euphoria",
        ZoneKind::Effect { .. } => "effect",
        ZoneKind::Sample(_) => "sample",
        ZoneKind::FreestyleCrossfade => "freestyle_crossfade",
    };
    let mut champs = vec![("zone", json!(nom)), ("lane", json!(nom_lane(lane)))];
    match kind {
        ZoneKind::Effect { effect, all } => {
            let effect = match effect {
                EffectKind::Filter => "filter",
                EffectKind::BeatRoll => "beat_roll",
                EffectKind::Delay => "delay",
            };
            champs.push(("effect", json!(effect)));
            champs.push(("all", json!(all)));
        }
        ZoneKind::Sample(sample) => champs.push(("sample", json!(sample))),
        _ => {}
    }
    champs
}

fn nom_lane(lane: Lane) -> &'static str {
    match lane {
        Lane::Green => "green",
        Lane::Blue => "blue",
        Lane::Red => "red",
    }
}

fn cible(target: CrossfadeTarget) -> &'static str {
    match target {
        CrossfadeTarget::Green => "green",
        CrossfadeTarget::Centre => "centre",
        CrossfadeTarget::Blue => "blue",
    }
}
