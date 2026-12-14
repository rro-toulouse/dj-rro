//! Seam : crossfade freestyle dans le `Renderer`. La Zone et ses repères
//! ne changent pas l'audio : le joueur mixe librement. La Zone est signalée par ses Engine
//! Events d'entrée et de sortie, comme les autres.

use rro_core::{
    channel, CrossfadeTarget, EngineEvent, EngineEventKind, Lane, Mix, PlayNote, PlayNoteKind,
    RendererConfig, Stem, Timeline, TransportCommand, TurntableState, Zone, ZoneKind,
};

const FRAMES: usize = 4_096;

/// Zone de crossfade freestyle sur [1 024 ; 3 072[, avec un repère Green et un Blue tenu.
fn freestyle() -> Timeline {
    let repere = |target, start, end| PlayNote {
        kind: PlayNoteKind::FreestyleCue(target),
        start,
        end,
    };
    Timeline::new(vec![Zone {
        kind: ZoneKind::FreestyleCrossfade,
        lane: Lane::Red,
        start: 1_024,
        end: 3_072,
    }])
    .with_play_notes(vec![
        repere(CrossfadeTarget::Green, 1_200, None),
        repere(CrossfadeTarget::Blue, 2_000, Some(2_500)),
    ])
}

/// Stems distincts, pour que le Crossfader s'entende : Green 0,5, Blue −0,25, Red 0,1. Le
/// joueur balaie le Crossfader d'un bout à l'autre. Renvoie l'audio et les Engine Events.
fn jouer(timeline: Timeline) -> (Vec<f32>, Vec<EngineEvent>) {
    let (mut controller, mut renderer) = channel(RendererConfig {
        preroll_frames: 0,
        ..RendererConfig::default()
    });
    let stem = |v: f32| Stem::from_interleaved(vec![v; FRAMES * 2]);
    controller
        .submit(Mix::new(stem(0.5), stem(-0.25), stem(0.1)).with_timeline(timeline))
        .unwrap();
    renderer.render(&mut [0.0; 0]); // bascule du Mix
    renderer.apply(TransportCommand::Play);
    let mut audio = Vec::new();
    let mut out = [0.0; 256];
    for i in 0..(FRAMES / 128) {
        renderer.apply(TurntableState {
            crossfader: (i as f32 / 16.0).sin(),
            ..TurntableState::default()
        });
        renderer.render(&mut out);
        audio.extend_from_slice(&out);
    }
    (audio, controller.events().collect())
}

#[test]
fn le_crossfade_freestyle_ne_change_pas_l_audio() {
    let (sans, _) = jouer(Timeline::default());
    let (avec, _) = jouer(freestyle());
    assert!(sans.iter().any(|&s| s != 0.0));
    assert_eq!(sans, avec);
}

#[test]
fn l_entree_et_la_sortie_de_la_zone_sont_publiees() {
    let (_, events) = jouer(freestyle());
    let zone = |e: &&EngineEvent| {
        matches!(
            e.kind,
            EngineEventKind::ZoneEnter {
                kind: ZoneKind::FreestyleCrossfade,
                ..
            } | EngineEventKind::ZoneExit {
                kind: ZoneKind::FreestyleCrossfade,
                ..
            }
        )
    };
    let positions: Vec<i64> = events.iter().filter(zone).map(|e| e.position).collect();
    assert_eq!(positions, vec![1_024, 3_072]);
}
