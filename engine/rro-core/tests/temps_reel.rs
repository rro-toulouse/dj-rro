//! Test temps réel (PRD M1, CA-10) : aucune allocation ni libération dans la zone temps réel.
//!
//! Un allocateur global instrumenté compte toute allocation ou libération faite pendant que le
//! drapeau du thread courant est levé. Il ne panique pas (une panique alloue) : le test lit le compteur.

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::sync::atomic::{AtomicUsize, Ordering};

use rro_core::{
    channel, Command, Mix, OverrideSource, RendererConfig, Stem, TransportCommand, TransportState,
    TurntableState,
};

struct Instrumente;

static VIOLATIONS: AtomicUsize = AtomicUsize::new(0);

thread_local! {
    static EN_ZONE: Cell<bool> = const { Cell::new(false) };
}

fn compter() {
    if EN_ZONE.try_with(Cell::get).unwrap_or(false) {
        VIOLATIONS.fetch_add(1, Ordering::Relaxed);
    }
}

unsafe impl GlobalAlloc for Instrumente {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        compter();
        unsafe { System.alloc(layout) }
    }
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        compter();
        unsafe { System.alloc_zeroed(layout) }
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        compter();
        unsafe { System.dealloc(ptr, layout) }
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        compter();
        unsafe { System.realloc(ptr, layout, new_size) }
    }
}

#[global_allocator]
static ALLOCATEUR: Instrumente = Instrumente;

/// Exécute `f` dans la zone temps réel et renvoie le nombre d'allocations et libérations qui y ont eu lieu.
fn en_zone<R>(f: impl FnOnce() -> R) -> (R, usize) {
    let avant = VIOLATIONS.load(Ordering::Relaxed);
    EN_ZONE.with(|z| z.set(true));
    let r = f();
    EN_ZONE.with(|z| z.set(false));
    (r, VIOLATIONS.load(Ordering::Relaxed) - avant)
}

fn mix(valeur: f32, frames: usize) -> Mix {
    let stem = || Stem::from_interleaved(vec![valeur; frames * 2]);
    Mix::new(stem(), stem(), stem())
}

#[test]
fn rendu_commandes_et_bascule_n_allouent_ni_ne_liberent_sur_le_thread_audio() {
    // L'instrument lui-même : une allocation dans la zone est comptée.
    let ((), n) = en_zone(|| drop(Box::new(1u64)));
    assert_eq!(
        n, 2,
        "l'allocateur instrumenté doit voir l'allocation et la libération"
    );

    let (mut controller, mut renderer) = channel(RendererConfig {
        preroll_frames: 256,
        ..RendererConfig::default()
    });
    let mut buffer = vec![0.0f32; 128 * 2];
    let mut total = 0;
    let mut rendre = |renderer: &mut rro_core::Renderer, blocs: usize| {
        for _ in 0..blocs {
            let ((), n) = en_zone(|| renderer.render(&mut buffer));
            total += n;
        }
    };

    controller.submit(mix(0.25, 4_096)).unwrap();
    rendre(&mut renderer, 2); // bascule du premier Mix, à l'arrêt
    controller.send(TransportCommand::Play).unwrap();
    rendre(&mut renderer, 6); // Pré-roll puis lecture
                              // Crossfader : commandes Input et calcul des gains lissés.
    for x in [-1.0, -0.9, 1.0, 0.0] {
        controller
            .send(TurntableState {
                crossfader: x,
                ..TurntableState::default()
            })
            .unwrap();
        rendre(&mut renderer, 1);
    }
    // Overrides : activation, changement de source gagnante, libération (transitions lissées).
    for (source, target) in [
        (OverrideSource::Centre, Some(0.0)),
        (OverrideSource::Euphoria, Some(-1.0)),
        (OverrideSource::Euphoria, None),
        (OverrideSource::Centre, None),
    ] {
        controller
            .send(Command::CrossfaderOverride { source, target })
            .unwrap();
        rendre(&mut renderer, 1);
    }
    controller.send(TransportCommand::Pause).unwrap();
    rendre(&mut renderer, 3);
    controller.send(TransportCommand::Play).unwrap();
    rendre(&mut renderer, 3);
    controller.send(TransportCommand::Seek(100)).unwrap();
    rendre(&mut renderer, 2);
    controller.send(TransportCommand::Seek(1_000_000)).unwrap();
    rendre(&mut renderer, 2);
    assert_eq!(renderer.snapshot().state, TransportState::Ended);
    controller.send(TransportCommand::Seek(0)).unwrap();
    rendre(&mut renderer, 3); // relance depuis Ended
    assert_eq!(renderer.snapshot().state, TransportState::Playing);

    controller.submit(mix(0.5, 2_048)).unwrap();
    rendre(&mut renderer, 2); // bascule en pleine lecture
    assert_eq!(renderer.snapshot().state, TransportState::Stopped);

    assert_eq!(
        total, 0,
        "allocations ou libérations dans la zone temps réel"
    );
    // L'ancien Mix est libéré ici, sur le thread de contrôle.
    assert_eq!(controller.collect(), 1);
}

#[test]
fn publier_des_engine_events_n_alloue_ni_ne_libere_sur_le_thread_audio() {
    use rro_core::{Lane, Section, TempoMarker, Timeline, Zone, ZoneKind};
    let timeline = Timeline::new(vec![
        Zone {
            kind: ZoneKind::Scratch,
            lane: Lane::Green,
            start: 300,
            end: 900,
        },
        Zone {
            kind: ZoneKind::Euphoria,
            lane: Lane::Red,
            start: 1_000,
            end: 1_800,
        },
    ])
    // Un temps toutes les 2 frames : la file finit par déborder, le compteur aussi.
    .with_tempo_markers(vec![TempoMarker {
        start: 0,
        beat_frames: 2.0,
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
    ]);
    let (mut controller, mut renderer) = channel(RendererConfig {
        preroll_frames: 128,
        ..RendererConfig::default()
    });
    controller
        .submit(mix(0.25, 4_096).with_timeline(timeline))
        .unwrap();
    let mut buffer = vec![0.0f32; 128 * 2];
    let mut total = 0;
    let mut rendre = |renderer: &mut rro_core::Renderer, blocs: usize| {
        for _ in 0..blocs {
            let ((), n) = en_zone(|| renderer.render(&mut buffer));
            total += n;
        }
    };
    rendre(&mut renderer, 1); // bascule
    controller.send(TransportCommand::Play).unwrap();
    rendre(&mut renderer, 40); // Pré-roll, Zones, Sections, temps, débordement, fin du Mix
    controller.send(TransportCommand::Seek(500)).unwrap();
    rendre(&mut renderer, 4);
    assert_eq!(
        total, 0,
        "allocations ou libérations dans la zone temps réel"
    );
    assert!(
        renderer.snapshot().events_dropped > 0,
        "la file aurait dû déborder"
    );
    assert_eq!(controller.events().count(), 1_024);
}

/// Faux effet sans allocation : un gain égal au paramètre.
struct GainSansAllocation;

impl rro_core::Effect for GainSansAllocation {
    fn process(&mut self, frame: [f32; 2], ctx: &rro_core::EffectContext) -> [f32; 2] {
        frame.map(|s| s * ctx.param)
    }
    fn reset(&mut self) {}
}

#[test]
fn les_effets_et_le_dial_n_allouent_ni_ne_liberent_sur_le_thread_audio() {
    use rro_core::{
        channel_with_effects, EffectBank, EffectKind, EffectSlot, Lane, Timeline, Zone, ZoneKind,
    };
    let fx = |lane, all, start, end| Zone {
        kind: ZoneKind::Effect {
            effect: EffectKind::Delay,
            all,
        },
        lane,
        start,
        end,
    };
    let timeline = Timeline::new(vec![
        fx(Lane::Green, false, 256, 1_024),
        fx(Lane::Blue, false, 512, 1_536),
        fx(Lane::Red, false, 768, 2_048),
        fx(Lane::Red, true, 2_304, 3_072),
    ]);
    let mut bank = EffectBank::new();
    for slot in [
        EffectSlot::Green,
        EffectSlot::Blue,
        EffectSlot::Red,
        EffectSlot::All,
    ] {
        bank.set(slot, EffectKind::Delay, Box::new(GainSansAllocation));
    }
    let (mut controller, mut renderer) = channel_with_effects(
        RendererConfig {
            preroll_frames: 0,
            ..RendererConfig::default()
        },
        bank,
    );
    controller
        .submit(mix(0.25, 4_096).with_timeline(timeline))
        .unwrap();
    let mut buffer = vec![0.0f32; 128 * 2];
    let mut total = 0;
    let mut rendre = |renderer: &mut rro_core::Renderer, blocs: usize| {
        for _ in 0..blocs {
            let ((), n) = en_zone(|| renderer.render(&mut buffer));
            total += n;
        }
    };
    rendre(&mut renderer, 1); // bascule
    controller.send(TransportCommand::Play).unwrap();
    for (i, dial) in [0.1f32, 0.3, 0.6, 0.9, 0.05, 0.4]
        .iter()
        .cycle()
        .take(30)
        .enumerate()
    {
        controller
            .send(TurntableState {
                effects_dial: *dial,
                crossfader: if i % 2 == 0 { -0.5 } else { 0.5 },
                ..TurntableState::default()
            })
            .unwrap();
        rendre(&mut renderer, 1);
    }
    assert_eq!(
        total, 0,
        "allocations ou libérations dans la zone temps réel"
    );
}

#[test]
fn le_sampler_n_alloue_ni_ne_libere_sur_le_thread_audio() {
    use rro_core::{buttons, Lane, TempoMarker, Timeline, Zone, ZoneKind};
    let zone = |lane, n| Zone {
        kind: ZoneKind::Sample(n),
        lane,
        start: 0,
        end: 16_384,
    };
    let timeline = Timeline::new(vec![
        zone(Lane::Green, 1),
        zone(Lane::Blue, 2),
        zone(Lane::Red, 1),
    ])
    .with_tempo_markers(vec![TempoMarker {
        start: 0,
        beat_frames: 1_000.0,
    }]);
    let sample = |frames: usize| Stem::from_interleaved(vec![0.1; frames * 2]);
    let (mut controller, mut renderer) = channel(RendererConfig {
        preroll_frames: 0,
        ..RendererConfig::default()
    });
    controller
        .submit(
            mix(0.25, 16_384)
                .with_timeline(timeline)
                .with_samples(vec![(1, sample(700)), (2, sample(3_000))]),
        )
        .unwrap();
    let mut buffer = vec![0.0f32; 128 * 2];
    let mut total = 0;
    let mut rendre = |renderer: &mut rro_core::Renderer| {
        let ((), n) = en_zone(|| renderer.render(&mut buffer));
        total += n;
    };
    rendre(&mut renderer); // bascule
    controller.send(TransportCommand::Play).unwrap();
    // Appuis, relances (fondu de l'ancienne voix) et fins de sample, sur les trois Lanes, puis un
    // seek qui coupe les voix.
    for i in 0..100u32 {
        let bits = match i % 4 {
            0 => buttons::GREEN | buttons::BLUE | buttons::RED,
            2 => buttons::RED,
            _ => 0,
        };
        controller
            .send(TurntableState {
                buttons: bits,
                ..TurntableState::default()
            })
            .unwrap();
        if i == 60 {
            controller.send(TransportCommand::Seek(1_000)).unwrap();
        }
        rendre(&mut renderer);
    }
    // Les voix ont bien joué : des départs sur les trois Lanes, dont des relances.
    let departs = controller
        .events()
        .filter(|e| matches!(e.kind, rro_core::EngineEventKind::SampleTriggered(_)))
        .count();
    assert!(departs >= 30, "{departs} départs");
    assert_eq!(
        total, 0,
        "allocations ou libérations dans la zone temps réel"
    );
}

#[test]
fn publier_les_engine_events_d_input_n_alloue_ni_ne_libere_sur_le_thread_audio() {
    use rro_core::{buttons, TurntableState};
    let (mut controller, mut renderer) = channel(RendererConfig {
        preroll_frames: 0,
        ..RendererConfig::default()
    });
    controller.submit(mix(0.25, 48_000)).unwrap();
    let mut buffer = vec![0.0f32; 128 * 2];
    renderer.render(&mut buffer); // bascule
    controller.send(TransportCommand::Play).unwrap();
    let mut total = 0;
    for bloc in 0..20 {
        // Boutons, Crossfader et platine changent à chaque état ; 40 états par buffer débordent
        // la place des événements d'input.
        let etats = if bloc % 5 == 0 { 40 } else { 2 };
        for i in 0..etats {
            let pair = i % 2 == 0;
            controller
                .send(TurntableState {
                    buttons: if pair {
                        buttons::GREEN | buttons::BLUE
                    } else {
                        buttons::RED
                    },
                    crossfader: if pair { -1.0 } else { 1.0 },
                    platter_speed: if pair { 2.0 } else { -2.0 },
                    ..TurntableState::default()
                })
                .unwrap();
        }
        let ((), n) = en_zone(|| renderer.render(&mut buffer));
        total += n;
    }
    assert_eq!(
        total, 0,
        "allocations ou libérations dans la zone temps réel"
    );
    assert!(
        renderer.snapshot().events_dropped > 0,
        "la place des événements d'input aurait dû déborder"
    );
}
