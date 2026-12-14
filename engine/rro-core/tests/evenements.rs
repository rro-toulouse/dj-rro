//! Seam : Engine Events publiés par le `Renderer` et vidés par le `Controller` (PRD M5a, #85,
//! CA-4).
//!
//! Un événement naît du franchissement d'une position pendant la lecture : chaque buffer publie
//! ce qui tombe dans sa plage de Song Position `[p, p + frames)`. Un seek ne franchit rien. Dans
//! un buffer, l'ordre est fixe : fins de Zone, débuts de Section, débuts de Zone, temps, fin du
//! Mix ; chaque type reste trié par position.

use rro_core::{
    channel, Controller, EngineEvent, EngineEventKind, Lane, Mix, Renderer, RendererConfig,
    Section, Stem, TempoMarker, Timeline, TransportCommand, Zone, ZoneKind,
};

const PREROLL: i64 = 256;
const FRAMES: usize = 2_048;

fn zone(kind: ZoneKind, lane: Lane, start: i64, end: i64) -> Zone {
    Zone {
        kind,
        lane,
        start,
        end,
    }
}

/// Tempo de 512 frames à 0 ; Sections « A » (0) et « B » (1 024) ; Scratch Zone Green
/// [256 ; 768[ ; Euphoria Phrase [1 000 ; 1 500[.
fn timeline() -> Timeline {
    Timeline::new(vec![
        zone(ZoneKind::Scratch, Lane::Green, 256, 768),
        zone(ZoneKind::Euphoria, Lane::Red, 1_000, 1_500),
    ])
    .with_tempo_markers(vec![TempoMarker {
        start: 0,
        beat_frames: 512.0,
    }])
    .with_sections(vec![
        Section {
            start: 0,
            name: "A".into(),
        },
        Section {
            start: 1_024,
            name: "B".into(),
        },
    ])
}

fn moteur(timeline: Timeline, preroll: i64, frames: usize) -> (Controller, Renderer) {
    let (mut controller, mut renderer) = channel(RendererConfig {
        preroll_frames: preroll,
        ..RendererConfig::default()
    });
    let stem = || Stem::from_interleaved(vec![0.0; frames * 2]);
    controller
        .submit(Mix::new(stem(), stem(), stem()).with_timeline(timeline))
        .unwrap();
    let mut out = [0.0; 256];
    renderer.render(&mut out[..0]); // bascule du Mix
    (controller, renderer)
}

fn rendre(renderer: &mut Renderer, buffers: usize) {
    let mut out = [0.0; 256];
    for _ in 0..buffers {
        renderer.render(&mut out);
    }
}

fn evenements(controller: &mut Controller) -> Vec<EngineEvent> {
    controller.events().collect()
}

fn ev(kind: EngineEventKind, position: i64) -> EngineEvent {
    EngineEvent { kind, position }
}

use EngineEventKind::*;

#[test]
fn une_lecture_complete_publie_chaque_evenement_une_fois_a_sa_position() {
    let (mut controller, mut renderer) = moteur(timeline(), PREROLL, FRAMES);
    controller.send(TransportCommand::Play).unwrap();
    // Pré-roll + Mix = 2 304 frames = 18 buffers ; 2 de plus, à l'arrêt.
    rendre(&mut renderer, 20);
    let attendu = vec![
        // [0 ; 128[ : début de Section, puis temps.
        ev(SectionStart(0), 0),
        ev(Beat, 0),
        ev(
            ZoneEnter {
                kind: ZoneKind::Scratch,
                lane: Lane::Green,
            },
            256,
        ),
        ev(Beat, 512),
        ev(
            ZoneExit {
                kind: ZoneKind::Scratch,
                lane: Lane::Green,
            },
            768,
        ),
        ev(
            ZoneEnter {
                kind: ZoneKind::Euphoria,
                lane: Lane::Red,
            },
            1_000,
        ),
        ev(SectionStart(1), 1_024),
        ev(Beat, 1_024),
        ev(
            ZoneExit {
                kind: ZoneKind::Euphoria,
                lane: Lane::Red,
            },
            1_500,
        ),
        ev(Beat, 1_536),
        ev(MixEnded, FRAMES as i64),
    ];
    assert_eq!(evenements(&mut controller), attendu);
    assert_eq!(renderer.snapshot().events_dropped, 0);
}

#[test]
fn un_seek_en_avant_ne_publie_rien_de_la_plage_sautee() {
    let (mut controller, mut renderer) = moteur(timeline(), 0, FRAMES);
    controller.send(TransportCommand::Play).unwrap();
    rendre(&mut renderer, 1); // [0 ; 128[
    controller.send(TransportCommand::Seek(1_400)).unwrap();
    rendre(&mut renderer, 10);
    let attendu = vec![
        ev(SectionStart(0), 0),
        ev(Beat, 0),
        // Après le seek : la fin de l'Euphoria Phrase est franchie, son début ne l'a pas été.
        ev(
            ZoneExit {
                kind: ZoneKind::Euphoria,
                lane: Lane::Red,
            },
            1_500,
        ),
        ev(Beat, 1_536),
        ev(MixEnded, FRAMES as i64),
    ];
    assert_eq!(evenements(&mut controller), attendu);
}

#[test]
fn en_pause_rien_n_est_publie() {
    let (mut controller, mut renderer) = moteur(timeline(), 0, FRAMES);
    controller.send(TransportCommand::Play).unwrap();
    rendre(&mut renderer, 2);
    let _ = evenements(&mut controller);
    controller.send(TransportCommand::Pause).unwrap();
    rendre(&mut renderer, 8);
    assert_eq!(evenements(&mut controller), vec![]);
}

#[test]
fn une_file_pleine_compte_les_evenements_perdus() {
    // Un temps par frame : 128 événements par buffer, 1 280 en 10 buffers, pour 1 024 places.
    let dense = Timeline::new(vec![]).with_tempo_markers(vec![TempoMarker {
        start: 0,
        beat_frames: 1.0,
    }]);
    let (mut controller, mut renderer) = moteur(dense, 0, 4_096);
    controller.send(TransportCommand::Play).unwrap();
    rendre(&mut renderer, 10);
    assert_eq!(renderer.snapshot().events_dropped, 1_280 - 1_024);
    assert_eq!(evenements(&mut controller).len(), 1_024);
}
