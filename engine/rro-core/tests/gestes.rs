//! Seam : gestes publiés en Engine Events (PRD M5a, #87, CA-7, CA-8 ; ADR 0008).
//!
//! `RewindGesture` : la dernière Platter Speed reçue reste sous −1 tour/s pendant 100 ms
//! (4 800 frames rendues), une fois par geste, pendant la lecture, jamais pendant un Scratch.
//! `EuphoriaButton` : chaque changement du bit `EUPHORIA`, dans tous les états du transport.

use rro_core::{
    buttons, channel, Controller, EngineEventKind, Lane, Mix, Renderer, RendererConfig, Stem,
    Timeline, TransportCommand, TurntableState, Zone, ZoneKind,
};

const FRAMES: usize = 4 * 48_000;

fn moteur(timeline: Timeline) -> (Controller, Renderer) {
    let (mut controller, renderer) = channel(RendererConfig {
        preroll_frames: 0,
        ..RendererConfig::default()
    });
    let stem = || Stem::from_interleaved(vec![0.0; FRAMES * 2]);
    controller
        .submit(Mix::new(stem(), stem(), stem()).with_timeline(timeline))
        .unwrap();
    controller.send(TransportCommand::Play).unwrap();
    (controller, renderer)
}

fn rendre(renderer: &mut Renderer, frames: usize) {
    let mut out = [0.0; 256];
    for _ in 0..frames / 128 {
        renderer.render(&mut out);
    }
}

fn platine(controller: &mut Controller, platter_speed: f32, boutons: u32) {
    controller
        .send(TurntableState {
            platter_speed,
            buttons: boutons,
            ..TurntableState::default()
        })
        .unwrap();
}

/// Positions des `RewindGesture` publiés depuis le dernier appel.
fn gestes(controller: &mut Controller) -> Vec<i64> {
    controller
        .events()
        .filter(|e| e.kind == EngineEventKind::RewindGesture)
        .map(|e| e.position)
        .collect()
}

/// États des `EuphoriaButton` publiés depuis le dernier appel.
fn euphoria(controller: &mut Controller) -> Vec<bool> {
    controller
        .events()
        .filter_map(|e| match e.kind {
            EngineEventKind::EuphoriaButton(pressed) => Some(pressed),
            _ => None,
        })
        .collect()
}

// --- CA-7 : geste de Rewind ------------------------------------------------------------------

#[test]
fn un_geste_tenu_une_seconde_est_publie_une_fois_quand_il_atteint_100_ms() {
    let (mut c, mut r) = moteur(Timeline::default());
    rendre(&mut r, 1_280); // Song Position 1 280
    platine(&mut c, -2.0, 0);
    rendre(&mut r, 48_000);
    assert_eq!(gestes(&mut c), [1_280 + 4_800]);
}

#[test]
fn apres_un_retour_au_dessus_du_seuil_un_nouveau_geste_est_publie() {
    let (mut c, mut r) = moteur(Timeline::default());
    platine(&mut c, -2.0, 0);
    rendre(&mut r, 9_600);
    platine(&mut c, 0.0, 0);
    rendre(&mut r, 1_280);
    platine(&mut c, -2.0, 0);
    rendre(&mut r, 9_600);
    assert_eq!(gestes(&mut c), [4_800, 9_600 + 1_280 + 4_800]);
}

#[test]
fn au_dessus_du_seuil_ou_trop_bref_il_n_y_a_pas_de_geste() {
    let (mut c, mut r) = moteur(Timeline::default());
    platine(&mut c, -0.9, 0);
    rendre(&mut r, 48_000);
    platine(&mut c, -2.0, 0);
    rendre(&mut r, 2_304); // 48 ms
    platine(&mut c, 0.0, 0);
    rendre(&mut r, 9_600);
    assert_eq!(gestes(&mut c), Vec::<i64>::new());
}

#[test]
fn pendant_un_scratch_il_n_y_a_pas_de_geste() {
    let (mut c, mut r) = moteur(Timeline::new(vec![Zone {
        kind: ZoneKind::Scratch,
        lane: Lane::Green,
        start: 0,
        end: FRAMES as i64,
    }]));
    platine(&mut c, -2.0, buttons::GREEN);
    rendre(&mut r, 48_000);
    assert!(r.snapshot().green_deck.mode == rro_core::DeckMode::Scratch);
    assert_eq!(gestes(&mut c), Vec::<i64>::new());
}

#[test]
fn en_pause_il_n_y_a_pas_de_geste() {
    let (mut c, mut r) = moteur(Timeline::default());
    c.send(TransportCommand::Pause).unwrap();
    platine(&mut c, -2.0, 0);
    rendre(&mut r, 48_000);
    assert_eq!(gestes(&mut c), Vec::<i64>::new());
}

// --- CA-8 : bouton Euphoria ------------------------------------------------------------------

#[test]
fn chaque_appui_et_chaque_relachement_du_bouton_euphoria_est_publie() {
    let (mut c, mut r) = moteur(Timeline::default());
    platine(&mut c, 0.0, buttons::EUPHORIA);
    rendre(&mut r, 128);
    // Même état : rien.
    platine(&mut c, 0.0, buttons::EUPHORIA | buttons::GREEN);
    rendre(&mut r, 128);
    platine(&mut c, 0.0, buttons::GREEN);
    rendre(&mut r, 128);
    assert_eq!(euphoria(&mut c), [true, false]);
}

#[test]
fn un_appui_et_un_relachement_entre_deux_buffers_donnent_les_deux_evenements() {
    let (mut c, mut r) = moteur(Timeline::default());
    platine(&mut c, 0.0, buttons::EUPHORIA);
    platine(&mut c, 0.0, 0);
    rendre(&mut r, 128);
    assert_eq!(euphoria(&mut c), [true, false]);
}

#[test]
fn le_bouton_euphoria_est_publie_aussi_en_pause() {
    let (mut c, mut r) = moteur(Timeline::default());
    c.send(TransportCommand::Pause).unwrap();
    platine(&mut c, 0.0, buttons::EUPHORIA);
    rendre(&mut r, 128);
    assert_eq!(euphoria(&mut c), [true]);
}

#[test]
fn apres_un_rewind_un_nouveau_geste_est_publie() {
    use rro_core::{Command, GestureConfig, Section};
    let (mut c, mut r) = {
        let (mut controller, renderer) = channel(RendererConfig {
            preroll_frames: 0,
            gestures: GestureConfig {
                rewind_speed: -1.0,
                ..GestureConfig::default()
            },
            ..RendererConfig::default()
        });
        let stem = || Stem::from_interleaved(vec![0.0; FRAMES * 2]);
        let timeline = Timeline::new(vec![]).with_sections(vec![Section {
            start: 0,
            name: "Intro".into(),
        }]);
        controller
            .submit(Mix::new(stem(), stem(), stem()).with_timeline(timeline))
            .unwrap();
        controller.send(TransportCommand::Play).unwrap();
        (controller, renderer)
    };
    let mut gestes_vus = 0;
    for essai in 0..3 {
        rendre(&mut r, 48_000); // 1 s de lecture, platine immobile
        platine(&mut c, -2.0, 0);
        rendre(&mut r, 9_600);
        let vus: Vec<_> = c
            .events()
            .filter(|e| e.kind == EngineEventKind::RewindGesture)
            .collect();
        assert_eq!(vus.len(), 1, "essai {essai} : geste non publié");
        gestes_vus += 1;
        // Le mini-Judge demande le Rewind ; la main continue puis s'arrête.
        c.send(Command::TriggerRewind).unwrap();
        rendre(&mut r, 9_600);
        platine(&mut c, 0.0, 0);
        rendre(&mut r, 38_400); // fin de l'effet (600 ms) et saut
    }
    assert_eq!(gestes_vus, 3);
}
