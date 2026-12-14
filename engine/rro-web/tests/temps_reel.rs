//! Test temps réel de la façade (PRD M12, CA-3 côté Rust) : ce que le worklet appelle dans
//! `process()` (copie dans l'inbox, `rro_submit`, `rro_render`, lecture des sorties, des Engine
//! Events et du snapshot) n'alloue ni ne libère. En wasm32, aucune allocation veut aussi dire que
//! la mémoire ne grandit pas pendant le rendu.
//!
//! Même instrument que `rro-core/tests/temps_reel.rs` : un allocateur global qui compte ce qui est
//! fait pendant que le drapeau du thread courant est levé, sans paniquer (une panique alloue).

mod common;

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::sync::atomic::{AtomicUsize, Ordering};

use common::{golden_dir, Moteur};
use rro_core::{buttons, OverrideSource, TurntableState};
use rro_web::*;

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

/// Un `process()` du worklet : copie `commandes` dans l'inbox, les verse, rend 128 frames, puis
/// lit les deux canaux, les Engine Events et le snapshot. Renvoie une somme de ce qui a été lu,
/// pour que rien ne soit optimisé.
fn process(engine: *mut Engine, commandes: &[CommandMessage]) -> f64 {
    unsafe {
        std::ptr::copy_nonoverlapping(commandes.as_ptr(), rro_inbox(engine), commandes.len());
        rro_submit(engine, commandes.len() as u32);
        let n = rro_render(engine, 128) as usize;
        let gauche = std::slice::from_raw_parts(rro_left(engine), 128);
        let droite = std::slice::from_raw_parts(rro_right(engine), 128);
        let events = std::slice::from_raw_parts(rro_events(engine), n);
        let snap = &*rro_snapshot(engine);
        f64::from(gauche[0] + droite[127])
            + events.iter().map(|e| e.position).sum::<f64>()
            + snap.song_position
    }
}

#[test]
fn process_n_alloue_ni_ne_libere() {
    // L'instrument lui-même : une allocation dans la zone est comptée.
    let ((), n) = en_zone(|| drop(Box::new(1u64)));
    assert_eq!(
        n, 2,
        "l'allocateur instrumenté doit voir l'allocation et la libération"
    );

    // Mix `fx`, Chart Expert : effets, Zone de sample, Beat Grid, donc des Engine Events.
    let mut moteur = Moteur::new();
    moteur
        .charger_dossier(&golden_dir().join("mixes/fx"), 5)
        .expect("chargement");
    let engine = moteur.0;
    let s = 48_000.0;
    let entree = |boutons: u32, crossfader: f32, dial: f32| TurntableState {
        buttons: boutons,
        crossfader,
        effects_dial: dial,
        platter_speed: 0.5,
        ..TurntableState::default()
    };
    // Chaque bloc reçoit au plus une liste de commandes, toutes construites hors de la zone.
    let mut plan: Vec<(f64, Vec<CommandMessage>)> = vec![
        (
            0.0,
            vec![
                CommandMessage::output_latency(0.0, 480.0),
                CommandMessage::offsets(0.0, 96.0, 48.0),
                CommandMessage::play(0.0),
            ],
        ),
        // Commandes horodatées, gardées en attente puis appliquées à leur bloc.
        (
            1.0 * s,
            vec![
                CommandMessage::input(3.0 * s, &entree(buttons::GREEN, -1.0, 0.2)),
                CommandMessage::input(4.0 * s, &entree(buttons::RED, 0.0, 0.8)),
                CommandMessage::input(4.1 * s, &entree(0, 1.0, 0.5)),
            ],
        ),
        (
            5.0 * s,
            vec![
                CommandMessage::crossfader_override(0.0, OverrideSource::Centre, Some(0.0)),
                CommandMessage::euphoria(0.0, true),
            ],
        ),
        (
            5.5 * s,
            vec![
                CommandMessage::crossfader_override(0.0, OverrideSource::Centre, None),
                CommandMessage::euphoria(0.0, false),
                CommandMessage::rewind(0.0),
            ],
        ),
        (
            7.0 * s,
            vec![
                CommandMessage::pause(0.0),
                CommandMessage {
                    kind: 99,
                    ..CommandMessage::play(0.0)
                },
            ],
        ),
        (7.5 * s, vec![CommandMessage::play(0.0)]),
        (8.0 * s, vec![CommandMessage::seek(0.0, 11.9 * s)]),
    ];
    plan.reverse();

    let mut total = 0;
    let mut events = 0.0;
    while unsafe { (*rro_snapshot(engine)).output_clock } < 10.0 * s {
        let clock = unsafe { (*rro_snapshot(engine)).output_clock };
        let commandes = match plan.last() {
            Some((quand, _)) if *quand <= clock => plan.pop().unwrap().1,
            _ => Vec::new(),
        };
        let (lu, n) = en_zone(|| process(engine, &commandes));
        total += n;
        events += lu;
    }

    assert!(plan.is_empty(), "plan non joué en entier");
    assert!(events.is_finite());
    assert_eq!(unsafe { (*rro_snapshot(engine)).state }, STATE_ENDED);
    assert_eq!(total, 0, "allocations ou libérations pendant process()");
}
