//! Seam : offsets de latence (PRD M7b, #153, CA-3). Pendant la lecture, la Song Position publiée
//! et les Engine Events d'input sont dans le repère de ce que le joueur entend :
//! `rendue − latence de sortie − offset audio` (engine.md §2). L'offset vidéo est publié pour
//! l'affichage.

use rro_core::{
    buttons, channel, Command, Controller, EngineEventKind, Lane, Mix, Renderer, RendererConfig,
    Stem, Timeline, TransportCommand, TurntableState,
};

const FRAMES: usize = 4 * 48_000;

fn moteur() -> (Controller, Renderer) {
    let (mut controller, renderer) = channel(RendererConfig {
        preroll_frames: 0,
        ..RendererConfig::default()
    });
    let stem = || Stem::from_interleaved(vec![0.0; FRAMES * 2]);
    controller
        .submit(Mix::new(stem(), stem(), stem()).with_timeline(Timeline::default()))
        .unwrap();
    (controller, renderer)
}

fn rendre(renderer: &mut Renderer, frames: usize) {
    let mut out = [0.0; 256];
    for _ in 0..frames / 128 {
        renderer.render(&mut out);
    }
}

#[test]
fn la_song_position_publiee_retire_la_latence_et_l_offset_audio() {
    let (mut c, mut r) = moteur();
    r.set_output_latency_frames(1_000);
    c.send(Command::SetOffsets {
        audio: 480,
        video: -240,
    })
    .unwrap();
    c.send(TransportCommand::Play).unwrap();
    rendre(&mut r, 12_800);

    let snap = r.snapshot();

    assert_eq!(snap.song_position_frames, 12_800 - 1_000 - 480);
    assert_eq!(snap.audio_offset_frames, 480);
    assert_eq!(snap.video_offset_frames, -240);
}

#[test]
fn en_pause_la_position_figee_ne_bouge_pas() {
    let (mut c, mut r) = moteur();
    r.set_output_latency_frames(1_000);
    c.send(Command::SetOffsets {
        audio: 480,
        video: 0,
    })
    .unwrap();
    c.send(TransportCommand::Play).unwrap();
    rendre(&mut r, 12_800);
    c.send(TransportCommand::Pause).unwrap();
    rendre(&mut r, 128);

    assert_eq!(r.snapshot().song_position_frames, 12_800);
}

#[test]
fn les_evenements_d_input_sont_dates_a_la_position_entendue() {
    let (mut c, mut r) = moteur();
    r.set_output_latency_frames(1_000);
    c.send(Command::SetOffsets {
        audio: 480,
        video: 0,
    })
    .unwrap();
    c.send(TransportCommand::Play).unwrap();
    rendre(&mut r, 12_800);
    c.send(TurntableState {
        buttons: buttons::GREEN | buttons::EUPHORIA,
        ..TurntableState::default()
    })
    .unwrap();
    rendre(&mut r, 128);
    // En pause, la position figée.
    c.send(TransportCommand::Pause).unwrap();
    rendre(&mut r, 128);
    c.send(TurntableState::default()).unwrap();
    rendre(&mut r, 128);

    let positions: Vec<(EngineEventKind, i64)> = c
        .events()
        .filter(|e| {
            matches!(
                e.kind,
                EngineEventKind::ButtonDown(_)
                    | EngineEventKind::ButtonUp(_)
                    | EngineEventKind::EuphoriaButton(_)
            )
        })
        .map(|e| (e.kind, e.position))
        .collect();
    let entendue = 12_800 - 1_000 - 480;
    assert_eq!(
        positions,
        [
            (EngineEventKind::EuphoriaButton(true), entendue),
            (EngineEventKind::ButtonDown(Lane::Green), entendue),
            (EngineEventKind::EuphoriaButton(false), 12_928),
            (EngineEventKind::ButtonUp(Lane::Green), 12_928),
        ]
    );
}

#[test]
fn sans_offset_ni_latence_rien_ne_change() {
    let (mut c, mut r) = moteur();
    c.send(TransportCommand::Play).unwrap();
    rendre(&mut r, 12_800);

    let snap = r.snapshot();

    assert_eq!(snap.song_position_frames, 12_800);
    assert_eq!((snap.audio_offset_frames, snap.video_offset_frames), (0, 0));
}
