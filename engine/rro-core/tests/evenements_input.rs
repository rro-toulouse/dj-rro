//! Seam : Engine Events d'input (PRD M7a, #135, CA-3) : `ButtonDown` / `ButtonUp`,
//! `CrossfaderZone` (zone du joueur) et `ScratchMotion`, datés au début du buffer où l'input
//! arrive, publiés dans tous les états du transport, dans l'ordre d'arrivée.

use rro_core::{
    buttons, channel, Command, Controller, CrossfaderZone, EngineEvent, EngineEventKind,
    GestureConfig, Lane, Mix, OverrideSource, PlatterMotion, Renderer, RendererConfig, Stem,
    Timeline, TransportCommand, TurntableState,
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
    controller.send(TransportCommand::Play).unwrap();
    (controller, renderer)
}

/// Rend `frames` frames, par buffers de 128.
fn rendre(renderer: &mut Renderer, frames: usize) {
    let mut out = [0.0; 256];
    for _ in 0..frames / 128 {
        renderer.render(&mut out);
    }
}

fn input(controller: &mut Controller, state: TurntableState) {
    controller.send(state).unwrap();
}

fn boutons(controller: &mut Controller, bits: u32) {
    input(
        controller,
        TurntableState {
            buttons: bits,
            ..TurntableState::default()
        },
    );
}

/// Les Engine Events d'input publiés depuis le dernier appel.
fn evenements(controller: &mut Controller) -> Vec<EngineEvent> {
    controller
        .events()
        .filter(|e| {
            matches!(
                e.kind,
                EngineEventKind::ButtonDown(_)
                    | EngineEventKind::ButtonUp(_)
                    | EngineEventKind::CrossfaderZone(_)
                    | EngineEventKind::ScratchMotion(_)
            )
        })
        .collect()
}

fn ev(kind: EngineEventKind, position: i64) -> EngineEvent {
    EngineEvent { kind, position }
}

#[test]
fn chaque_changement_de_bouton_de_lane_est_publie_au_debut_du_buffer() {
    let (mut c, mut r) = moteur();
    rendre(&mut r, 1_280);
    boutons(&mut c, buttons::GREEN | buttons::RED);
    boutons(&mut c, buttons::RED | buttons::BLUE);
    rendre(&mut r, 128);
    // Euphoria et Plus ne sont pas des boutons de Lane.
    boutons(&mut c, buttons::BLUE | buttons::EUPHORIA | buttons::PLUS);
    rendre(&mut r, 256);

    assert_eq!(
        evenements(&mut c),
        [
            ev(EngineEventKind::ButtonDown(Lane::Green), 1_280),
            ev(EngineEventKind::ButtonDown(Lane::Red), 1_280),
            ev(EngineEventKind::ButtonUp(Lane::Green), 1_280),
            ev(EngineEventKind::ButtonDown(Lane::Blue), 1_280),
            ev(EngineEventKind::ButtonUp(Lane::Red), 1_408),
        ]
    );
}

fn crossfader(controller: &mut Controller, position: f32) {
    input(
        controller,
        TurntableState {
            crossfader: position,
            ..TurntableState::default()
        },
    );
}

#[test]
fn la_zone_du_crossfader_du_joueur_est_publiee_a_chaque_changement_avec_hysteresis() {
    let (mut c, mut r) = moteur();
    // Seuil 0,5, hystérésis 0,05 : entrée au-delà de 0,55, sortie en deçà de 0,45.
    crossfader(&mut c, -0.54);
    rendre(&mut r, 128);
    crossfader(&mut c, -0.56);
    rendre(&mut r, 128);
    crossfader(&mut c, -0.46);
    rendre(&mut r, 128);
    crossfader(&mut c, -0.44);
    rendre(&mut r, 128);
    // D'une extrémité à l'autre dans un même buffer : deux changements.
    crossfader(&mut c, 1.0);
    crossfader(&mut c, -1.0);
    rendre(&mut r, 128);

    assert_eq!(
        evenements(&mut c),
        [
            ev(EngineEventKind::CrossfaderZone(CrossfaderZone::Green), 128),
            ev(EngineEventKind::CrossfaderZone(CrossfaderZone::Centre), 384),
            ev(EngineEventKind::CrossfaderZone(CrossfaderZone::Blue), 512),
            ev(EngineEventKind::CrossfaderZone(CrossfaderZone::Green), 512),
        ]
    );
}

#[test]
fn un_override_ne_change_pas_la_zone_du_joueur() {
    let (mut c, mut r) = moteur();
    c.send(Command::CrossfaderOverride {
        source: OverrideSource::Euphoria,
        target: Some(1.0),
    })
    .unwrap();
    rendre(&mut r, 48_000);
    // La position effective est à Blue ; le joueur, lui, reste au centre.
    crossfader(&mut c, 0.0);
    rendre(&mut r, 128);

    assert_eq!(evenements(&mut c), []);
}

fn platine(controller: &mut Controller, platter_speed: f32) {
    input(
        controller,
        TurntableState {
            platter_speed,
            ..TurntableState::default()
        },
    );
}

#[test]
fn le_sens_de_la_platine_est_publie_a_chaque_changement_avec_hysteresis() {
    let (mut c, mut r) = moteur();
    // Entrée au-delà de 0,15 tour/s, retour à l'arrêt en deçà de 0,10 tour/s.
    for (vitesse, frames) in [
        (0.14, 128),
        (0.16, 128),
        (0.11, 128),
        (0.09, 128),
        (-2.0, 128),
    ] {
        platine(&mut c, vitesse);
        rendre(&mut r, frames);
    }
    // D'un sens à l'autre dans un même buffer.
    platine(&mut c, 2.0);
    platine(&mut c, -0.2);
    rendre(&mut r, 128);
    // En arrière aussi, l'arrêt demande de repasser sous 0,10 tour/s.
    for vitesse in [-0.11, -0.09] {
        platine(&mut c, vitesse);
        rendre(&mut r, 128);
    }

    assert_eq!(
        evenements(&mut c),
        [
            ev(EngineEventKind::ScratchMotion(PlatterMotion::Up), 128),
            ev(EngineEventKind::ScratchMotion(PlatterMotion::Still), 384),
            ev(EngineEventKind::ScratchMotion(PlatterMotion::Down), 512),
            ev(EngineEventKind::ScratchMotion(PlatterMotion::Up), 640),
            ev(EngineEventKind::ScratchMotion(PlatterMotion::Down), 640),
            ev(EngineEventKind::ScratchMotion(PlatterMotion::Still), 896),
        ]
    );
}

#[test]
fn les_seuils_du_sens_se_reglent_dans_gesture_config() {
    let (mut c, renderer) = channel(RendererConfig {
        preroll_frames: 0,
        gestures: GestureConfig {
            scratch_motion_speed: 1.0,
            scratch_motion_hysteresis: 0.5,
            ..GestureConfig::default()
        },
        ..RendererConfig::default()
    });
    let mut r = renderer;
    for vitesse in [0.9, 1.1, 0.6, 0.4] {
        platine(&mut c, vitesse);
        rendre(&mut r, 128);
    }

    assert_eq!(
        evenements(&mut c),
        [
            ev(EngineEventKind::ScratchMotion(PlatterMotion::Up), 0),
            ev(EngineEventKind::ScratchMotion(PlatterMotion::Still), 0),
        ]
    );
}

#[test]
fn les_evenements_d_input_sont_publies_en_pause_a_la_position_figee() {
    let (mut c, mut r) = moteur();
    rendre(&mut r, 1_280);
    c.send(TransportCommand::Pause).unwrap();
    rendre(&mut r, 128);
    boutons(&mut c, buttons::RED);
    rendre(&mut r, 128);

    assert_eq!(
        evenements(&mut c),
        [ev(EngineEventKind::ButtonDown(Lane::Red), 1_280)]
    );
}

#[test]
fn ils_suivent_le_bouton_euphoria_dans_l_ordre_d_arrivee_et_precedent_les_temps() {
    let (mut c, renderer) = channel(RendererConfig {
        preroll_frames: 0,
        ..RendererConfig::default()
    });
    let mut r = renderer;
    let stem = || Stem::from_interleaved(vec![0.0; FRAMES * 2]);
    let timeline = Timeline::default().with_tempo_markers(vec![rro_core::TempoMarker {
        start: 0,
        beat_frames: 24_000.0,
    }]);
    c.submit(Mix::new(stem(), stem(), stem()).with_timeline(timeline))
        .unwrap();
    c.send(TransportCommand::Play).unwrap();
    input(
        &mut c,
        TurntableState {
            buttons: buttons::GREEN | buttons::EUPHORIA,
            platter_speed: 1.0,
            crossfader: 1.0,
            ..TurntableState::default()
        },
    );
    rendre(&mut r, 128);

    let kinds: Vec<EngineEventKind> = c.events().map(|e| e.kind).collect();
    assert_eq!(
        kinds,
        [
            EngineEventKind::EuphoriaButton(true),
            EngineEventKind::CrossfaderZone(CrossfaderZone::Blue),
            EngineEventKind::ScratchMotion(PlatterMotion::Up),
            EngineEventKind::ButtonDown(Lane::Green),
            EngineEventKind::Beat,
        ]
    );
}

#[test]
fn au_dela_de_32_changements_par_buffer_ils_sont_perdus_et_comptes() {
    let (mut c, mut r) = moteur();
    for i in 0..40 {
        boutons(&mut c, if i % 2 == 0 { buttons::GREEN } else { 0 });
    }
    rendre(&mut r, 128);

    assert_eq!(evenements(&mut c).len(), 32);
    assert_eq!(r.snapshot().events_dropped, 8);
}
