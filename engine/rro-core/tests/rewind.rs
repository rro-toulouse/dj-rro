//! Seam : Rewind dans le `Renderer` (PRD M5a, #88, CA-9), par `channel()`, les Engine Events et la
//! sortie audio.
//!
//! Sur `TriggerRewind`, une tête commune lit les trois Stems en arrière, de −1 à −4 en 600 ms
//! (28 800 frames, recul de 72 000 frames) ; puis la Song Position saute au Checkpoint avec un
//! fondu de 5 ms, le moteur publie `RewindDone`, et l'Override Rewind tient le Crossfader 3 s.
//!
//! Mix : Green = rampe (`n × 1e-6`), Blue et Red silencieux ; Sections A (0) et B (100 000).
//! Déclenché à 200 000, plus de 2 s après B : retour à B.

use std::f64::consts::TAU;

use rro_core::{
    buttons, channel, Command, Controller, CrossfaderConfig, DeckMode, EngineEventKind, Lane, Mix,
    OverrideSource, Renderer, RendererConfig, RewindConfig, Section, Stem, Timeline,
    TransportCommand, TurntableState, Zone, ZoneKind,
};

const FRAMES: usize = 400_000;
const DECLENCHEMENT: i64 = 200_000;
const EFFET: usize = 28_800;
const CHECKPOINT: i64 = 100_000;

fn rampe() -> Vec<f32> {
    (0..FRAMES).map(|n| n as f32 * 1e-6).collect()
}

fn sinus(f: f64) -> Vec<f32> {
    (0..FRAMES)
        .map(|n| (0.25 * (TAU * f * n as f64 / 48_000.0).sin()) as f32)
        .collect()
}

fn stereo(mono: &[f32]) -> Stem {
    Stem::from_interleaved(mono.iter().flat_map(|&s| [s, s]).collect())
}

fn timeline(zones: Vec<Zone>) -> Timeline {
    Timeline::new(zones).with_sections(vec![
        Section {
            start: 0,
            name: "A".into(),
        },
        Section {
            start: CHECKPOINT,
            name: "B".into(),
        },
    ])
}

fn moteur(
    green: &[f32],
    blue: &[f32],
    timeline: Timeline,
    rewind: RewindConfig,
) -> (Controller, Renderer) {
    let (mut controller, mut renderer) = channel(RendererConfig {
        preroll_frames: 0,
        crossfader: CrossfaderConfig {
            override_smoothing_s: 0.0,
            ..CrossfaderConfig::default()
        },
        rewind,
        ..RendererConfig::default()
    });
    let silence = stereo(&vec![0.0; FRAMES]);
    controller
        .submit(Mix::new(stereo(green), stereo(blue), silence).with_timeline(timeline))
        .unwrap();
    controller
        .send(TransportCommand::Seek(DECLENCHEMENT - 1_280))
        .unwrap();
    controller.send(TransportCommand::Play).unwrap();
    rendre(&mut renderer, 1_280); // Song Position 200 000
    (controller, renderer)
}

/// Rend `frames` frames par buffers de 128 et renvoie le canal gauche.
fn rendre(renderer: &mut Renderer, frames: usize) -> Vec<f32> {
    let mut gauche = Vec::with_capacity(frames);
    let mut out = [0.0; 256];
    for _ in 0..frames / 128 {
        renderer.render(&mut out);
        gauche.extend(out.iter().step_by(2));
    }
    gauche
}

fn ecart_max(s: &[f32]) -> f32 {
    s.windows(2)
        .map(|w| (w[1] - w[0]).abs())
        .fold(0.0, f32::max)
}

#[test]
fn l_effet_recule_la_tete_puis_la_song_position_saute_au_checkpoint() {
    let silence = vec![0.0; FRAMES];
    let (mut c, mut r) = moteur(
        &rampe(),
        &silence,
        timeline(vec![]),
        RewindConfig::default(),
    );
    let _ = c.events().count();
    c.send(Command::TriggerRewind).unwrap();
    // Effet : la sortie (rampe lue en arrière) décroît strictement.
    let effet = rendre(&mut r, EFFET - 128);
    assert!(
        effet.windows(2).all(|w| w[1] < w[0]),
        "la sortie doit décroître"
    );
    // La position publiée est celle de la tête : 72 000 frames de recul au total.
    let tete = r.snapshot().song_position_frames;
    let recul_attendu = DECLENCHEMENT - 72_000;
    assert!(
        (tete - recul_attendu).abs() < 2_000,
        "tête à {tete}, attendue vers {recul_attendu}"
    );
    rendre(&mut r, 128); // fin de l'effet, saut
    rendre(&mut r, 128);
    assert_eq!(r.snapshot().song_position_frames, CHECKPOINT + 128);
    let evenements: Vec<_> = c.events().map(|e| (e.kind, e.position)).collect();
    assert!(evenements.contains(&(EngineEventKind::RewindDone(Some(1)), CHECKPOINT)));
    assert!(evenements.contains(&(EngineEventKind::SectionStart(1), CHECKPOINT)));
    // Rien n'a été franchi pendant le recul : pas de Section A.
    assert!(!evenements.contains(&(EngineEventKind::SectionStart(0), 0)));
}

#[test]
fn apres_le_saut_l_override_rewind_tient_le_crossfader_trois_secondes() {
    let silence = vec![0.0; FRAMES];
    let (mut c, mut r) = moteur(
        &rampe(),
        &silence,
        timeline(vec![]),
        RewindConfig::default(),
    );
    c.send(Command::TriggerRewind).unwrap();
    rendre(&mut r, EFFET);
    rendre(&mut r, 128);
    assert_eq!(
        r.snapshot().crossfader_override,
        Some(OverrideSource::Rewind)
    );
    rendre(&mut r, 144_000 - 256);
    assert_eq!(
        r.snapshot().crossfader_override,
        Some(OverrideSource::Rewind)
    );
    rendre(&mut r, 256);
    assert_eq!(r.snapshot().crossfader_override, None);
}

#[test]
fn un_second_rewind_pendant_l_effet_est_ignore() {
    let silence = vec![0.0; FRAMES];
    let (mut c, mut r) = moteur(
        &rampe(),
        &silence,
        timeline(vec![]),
        RewindConfig::default(),
    );
    c.send(Command::TriggerRewind).unwrap();
    rendre(&mut r, 12_800);
    c.send(Command::TriggerRewind).unwrap();
    rendre(&mut r, EFFET - 12_800 + 128);
    assert_eq!(r.snapshot().song_position_frames, CHECKPOINT + 128);
    let termines = c
        .events()
        .filter(|e| matches!(e.kind, EngineEventKind::RewindDone(_)))
        .count();
    assert_eq!(termines, 1);
}

#[test]
fn un_deck_en_scratch_repasse_en_play_au_declenchement() {
    let silence = vec![0.0; FRAMES];
    let zone = Zone {
        kind: ZoneKind::Scratch,
        lane: Lane::Green,
        start: 0,
        end: FRAMES as i64,
    };
    let (mut c, mut r) = moteur(
        &rampe(),
        &silence,
        timeline(vec![zone]),
        RewindConfig::default(),
    );
    c.send(TurntableState {
        buttons: buttons::GREEN,
        ..TurntableState::default()
    })
    .unwrap();
    rendre(&mut r, 128);
    assert_eq!(r.snapshot().green_deck.mode, DeckMode::Scratch);
    c.send(Command::TriggerRewind).unwrap();
    rendre(&mut r, 128);
    assert_eq!(r.snapshot().green_deck.mode, DeckMode::Play);
}

#[test]
fn le_rewind_ne_clique_ni_au_demarrage_ni_au_saut() {
    let libre = {
        let (_, mut r) = moteur(
            &sinus(440.0),
            &sinus(660.0),
            timeline(vec![]),
            RewindConfig::default(),
        );
        ecart_max(&rendre(&mut r, 12_800))
    };
    // Pendant l'effet, la vitesse monte jusqu'à 4 : la pente aussi.
    let borne = libre * 4.2;
    let rendu = |fade_s: f32| {
        let (mut c, mut r) = moteur(
            &sinus(440.0),
            &sinus(660.0),
            timeline(vec![]),
            RewindConfig {
                fade_s,
                ..RewindConfig::default()
            },
        );
        let mut sortie = rendre(&mut r, 1_280);
        c.send(Command::TriggerRewind).unwrap();
        sortie.extend(rendre(&mut r, EFFET + 12_800));
        sortie
    };
    let avec_fondu = rendu(0.005);
    assert!(
        ecart_max(&avec_fondu) <= borne,
        "écart {} > {borne}",
        ecart_max(&avec_fondu)
    );
    // Témoin : sans fondu, le saut dépasse la borne.
    let sans_fondu = rendu(0.0);
    assert!(
        ecart_max(&sans_fondu) > borne,
        "écart {}",
        ecart_max(&sans_fondu)
    );
}

fn autre_mix() -> Mix {
    let silence = stereo(&vec![0.0; FRAMES]);
    Mix::new(silence.clone(), silence.clone(), silence).with_timeline(timeline(vec![]))
}

#[test]
fn un_nouveau_mix_pendant_l_effet_annule_le_rewind() {
    let silence = vec![0.0; FRAMES];
    let (mut c, mut r) = moteur(
        &rampe(),
        &silence,
        timeline(vec![]),
        RewindConfig::default(),
    );
    c.send(Command::TriggerRewind).unwrap();
    rendre(&mut r, 12_800);
    assert!(r.snapshot().rewinding);

    c.submit(autre_mix()).unwrap();
    rendre(&mut r, 128);

    assert!(
        !r.snapshot().rewinding,
        "le Rewind de l'ancien Mix doit s'arrêter"
    );
    // Le nouveau Mix se joue depuis le début, et un nouveau Rewind peut partir.
    c.send(TransportCommand::Seek(DECLENCHEMENT)).unwrap();
    c.send(TransportCommand::Play).unwrap();
    rendre(&mut r, 1_280);
    let _ = c.events().count();
    c.send(Command::TriggerRewind).unwrap();
    rendre(&mut r, EFFET + 256);
    assert!(c
        .events()
        .any(|e| matches!(e.kind, EngineEventKind::RewindDone(_))));
}

#[test]
fn un_nouveau_mix_relache_l_override_rewind() {
    let silence = vec![0.0; FRAMES];
    let (mut c, mut r) = moteur(
        &rampe(),
        &silence,
        timeline(vec![]),
        RewindConfig::default(),
    );
    c.send(Command::TriggerRewind).unwrap();
    rendre(&mut r, EFFET + 128);
    assert_eq!(
        r.snapshot().crossfader_override,
        Some(OverrideSource::Rewind)
    );

    c.submit(autre_mix()).unwrap();
    c.send(TransportCommand::Play).unwrap();
    rendre(&mut r, 256);

    assert_eq!(r.snapshot().crossfader_override, None);
}

#[test]
fn un_nouveau_mix_juste_apres_le_saut_ne_reprend_pas_la_traine_de_l_ancien() {
    let silence = vec![0.0; FRAMES];
    let (mut c, mut r) = moteur(
        &rampe(),
        &silence,
        timeline(vec![]),
        RewindConfig::default(),
    );
    c.send(Command::TriggerRewind).unwrap();
    rendre(&mut r, EFFET); // le saut tombe à la fin de ce buffer : la traîne de 5 ms reste

    let silence = stereo(&vec![0.0; FRAMES]);
    c.submit(Mix::new(stereo(&rampe()), silence.clone(), silence).with_timeline(timeline(vec![])))
        .unwrap();
    c.send(TransportCommand::Play).unwrap();
    let debut = rendre(&mut r, 128);

    // La rampe du nouveau Mix depuis 0, sans la tête de l'ancien (vers 0,1).
    let max = debut.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
    assert!(max < 0.001, "traîne de l'ancien Mix entendue : {max}");
}
