//! Seam : paire `Controller` (thread de contrôle) + `Renderer` (thread audio) reliée par des files
//! sans verrou (PRD M1, CA-11).

use rro_core::{channel, Mix, RendererConfig, Stem, TransportCommand, TransportState};

const PREROLL: i64 = 8;

fn mix_constant(valeur: f32, frames: usize) -> Mix {
    let stem = || Stem::from_interleaved(vec![valeur; frames * 2]);
    Mix::new(stem(), stem(), stem())
}

fn config() -> RendererConfig {
    RendererConfig {
        preroll_frames: PREROLL,
        ..RendererConfig::default()
    }
}

#[test]
fn une_commande_envoyee_s_applique_au_debut_du_buffer_suivant() {
    let (mut controller, mut renderer) = channel(config());
    renderer.load(mix_constant(1.0, 64));
    controller
        .send(TransportCommand::Play)
        .expect("file de commandes");
    assert_eq!(renderer.snapshot().state, TransportState::Stopped);

    renderer.render(&mut [0.0; 4 * 2]);
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Playing);
    assert_eq!(snap.song_position_frames, -PREROLL + 4);
}

#[test]
fn apres_la_bascule_d_un_mix_en_lecture_le_transport_est_arrete_au_debut_du_preroll() {
    let (mut controller, mut renderer) = channel(config());
    renderer.load(mix_constant(1.0, 64));
    controller.send(TransportCommand::Play).unwrap();
    renderer.render(&mut [0.0; 20 * 2]);
    assert_eq!(renderer.snapshot().state, TransportState::Playing);

    controller
        .submit(mix_constant(0.5, 32))
        .expect("file des Mix");
    let mut premier = [f32::NAN; 4 * 2];
    renderer.render(&mut premier);

    assert!(premier.iter().all(|&s| s == 0.0), "premier buffer non nul");
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Stopped);
    assert_eq!(snap.song_position_frames, -PREROLL);
}

#[test]
fn l_ancien_mix_revient_au_controller_qui_le_libere() {
    let (mut controller, mut renderer) = channel(config());
    controller.submit(mix_constant(1.0, 64)).unwrap();
    renderer.render(&mut [0.0; 2 * 2]);
    // Premier Mix : rien à renvoyer.
    assert_eq!(controller.collect(), 0);

    controller.submit(mix_constant(0.5, 32)).unwrap();
    assert_eq!(controller.collect(), 0, "pas encore basculé");
    renderer.render(&mut [0.0; 2 * 2]);
    assert_eq!(controller.collect(), 1);
}

#[test]
fn une_bascule_deja_en_attente_rend_le_mix_a_l_appelant() {
    let (mut controller, mut renderer) = channel(config());
    controller.submit(mix_constant(1.0, 64)).unwrap();
    let refuse = controller
        .submit(mix_constant(0.5, 32))
        .expect_err("une seule bascule en attente");
    assert_eq!(refuse.frames(), 32);

    renderer.render(&mut [0.0; 2 * 2]);
    controller.submit(refuse).expect("la file s'est libérée");
}

#[test]
fn un_mix_soumis_avec_play_dans_le_meme_intervalle_est_joue() {
    let (mut controller, mut renderer) = channel(config());
    controller.submit(mix_constant(1.0, 64)).unwrap();
    controller.send(TransportCommand::Play).unwrap();
    let mut out = [0.0; (PREROLL as usize + 2) * 2];
    renderer.render(&mut out);
    assert_eq!(renderer.snapshot().state, TransportState::Playing);
    assert!(out[PREROLL as usize * 2..].iter().all(|&s| s != 0.0));
}

#[test]
fn le_controller_lit_le_snapshot_publie_a_la_fin_du_dernier_buffer() {
    let (mut controller, mut renderer) = channel(config());
    // Avant tout rendu : l'état initial.
    let initial = controller.snapshot();
    assert_eq!(initial.state, TransportState::Stopped);
    assert_eq!(initial.output_clock_frames, 0);

    controller.submit(mix_constant(1.0, 64)).unwrap();
    controller.send(TransportCommand::Play).unwrap();
    renderer.render(&mut [0.0; 4 * 2]);
    renderer.render(&mut [0.0; 6 * 2]);

    let snap = controller.snapshot();
    assert_eq!(snap, renderer.snapshot());
    assert_eq!(snap.output_clock_frames, 10);
    // Sans nouveau rendu, le dernier snapshot connu reste lisible.
    assert_eq!(controller.snapshot(), snap);
}
