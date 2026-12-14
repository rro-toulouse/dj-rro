//! Seam : `Renderer` piloté par un Mix construit en mémoire (PRD M1, CA-3 à CA-6).

use rro_core::{Mix, Renderer, RendererConfig, Stem, TransportCommand, TransportState};

const PREROLL: i64 = 8;

fn stem_constant(valeur: f32, frames: usize) -> Stem {
    Stem::from_interleaved(vec![valeur; frames * 2])
}

/// Mix de `frames` frames dont chaque Stem vaut 1.0 : la somme vaut 3.0 avant headroom.
fn mix_constant(frames: usize) -> Mix {
    Mix::new(
        stem_constant(1.0, frames),
        stem_constant(1.0, frames),
        stem_constant(1.0, frames),
    )
}

fn renderer_charge(frames: usize) -> Renderer {
    let mut renderer = Renderer::new(RendererConfig {
        preroll_frames: PREROLL,
        ..RendererConfig::default()
    });
    renderer.load(mix_constant(frames));
    renderer
}

fn rendre(renderer: &mut Renderer, frames: usize) -> Vec<f32> {
    let mut out = vec![f32::NAN; frames * 2];
    renderer.render(&mut out);
    out
}

#[test]
fn apres_chargement_le_transport_est_arrete_au_debut_du_preroll() {
    let renderer = renderer_charge(16);
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Stopped);
    assert_eq!(snap.song_position_frames, -PREROLL);
    assert_eq!(snap.output_clock_frames, 0);
}

#[test]
fn arrete_la_sortie_est_nulle_et_seule_l_output_clock_avance() {
    let mut renderer = renderer_charge(16);
    let out = rendre(&mut renderer, 5);
    assert!(out.iter().all(|&s| s == 0.0));
    let snap = renderer.snapshot();
    assert_eq!(snap.output_clock_frames, 5);
    assert_eq!(snap.song_position_frames, -PREROLL);
}

#[test]
fn en_lecture_la_song_position_avance_comme_l_output_clock() {
    let mut renderer = renderer_charge(16);
    rendre(&mut renderer, 3);
    renderer.apply(TransportCommand::Play);
    rendre(&mut renderer, 5);
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Playing);
    assert_eq!(snap.output_clock_frames, 8);
    assert_eq!(snap.song_position_frames, -PREROLL + 5);
}

#[test]
fn les_stems_sont_silencieux_pendant_le_preroll_puis_sommes_avec_6_db_de_headroom() {
    let mut renderer = renderer_charge(16);
    renderer.apply(TransportCommand::Play);
    let preroll = rendre(&mut renderer, PREROLL as usize);
    assert!(preroll.iter().all(|&s| s == 0.0), "Pré-roll non silencieux");

    let mix = rendre(&mut renderer, 4);
    // 3 Stems à 1.0, −6 dB : 3 × 10^(−6/20) ≈ 1.50356.
    for s in mix {
        assert!((s - 1.503_56).abs() < 1e-4, "échantillon {s}");
    }
}

#[test]
fn a_la_fin_des_stems_le_transport_passe_a_ended_silence_et_position_figee() {
    let mut renderer = renderer_charge(4);
    renderer.apply(TransportCommand::Play);
    rendre(&mut renderer, PREROLL as usize + 2);
    assert_eq!(renderer.snapshot().state, TransportState::Playing);

    let out = rendre(&mut renderer, 6);
    // 2 frames de Mix, puis silence.
    assert!(out[..4].iter().all(|&s| s != 0.0));
    assert!(out[4..].iter().all(|&s| s == 0.0));

    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Ended);
    assert_eq!(snap.song_position_frames, 4);
    assert_eq!(snap.output_clock_frames, PREROLL + 8);

    rendre(&mut renderer, 10);
    assert_eq!(renderer.snapshot().song_position_frames, 4);
}

#[test]
fn en_pause_la_sortie_est_nulle_la_song_position_figee_et_l_output_clock_avance() {
    let mut renderer = renderer_charge(64);
    renderer.apply(TransportCommand::Play);
    rendre(&mut renderer, PREROLL as usize + 3);
    renderer.apply(TransportCommand::Pause);

    let out = rendre(&mut renderer, 10);
    assert!(out.iter().all(|&s| s == 0.0), "pause non silencieuse");
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Paused);
    assert_eq!(snap.song_position_frames, 3);
    assert_eq!(snap.output_clock_frames, PREROLL + 13);
}

#[test]
fn play_apres_pause_reprend_a_la_meme_song_position() {
    let mut renderer = renderer_charge(64);
    renderer.apply(TransportCommand::Play);
    rendre(&mut renderer, PREROLL as usize + 3);
    renderer.apply(TransportCommand::Pause);
    rendre(&mut renderer, 10);

    renderer.apply(TransportCommand::Play);
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Playing);
    assert_eq!(snap.song_position_frames, 3);

    let out = rendre(&mut renderer, 2);
    assert!(
        out.iter().all(|&s| s != 0.0),
        "la reprise doit rendre le Mix"
    );
    assert_eq!(renderer.snapshot().song_position_frames, 5);
}

#[test]
fn seek_en_lecture_reancre_la_song_position_et_continue() {
    let mut renderer = renderer_charge(64);
    renderer.apply(TransportCommand::Play);
    rendre(&mut renderer, PREROLL as usize + 20);
    renderer.apply(TransportCommand::Seek(5));
    assert_eq!(renderer.snapshot().song_position_frames, 5);

    rendre(&mut renderer, 4);
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Playing);
    assert_eq!(snap.song_position_frames, 9);
}

#[test]
fn seek_avant_le_preroll_est_borne_a_moins_le_preroll() {
    let mut renderer = renderer_charge(64);
    renderer.apply(TransportCommand::Play);
    rendre(&mut renderer, PREROLL as usize + 20);
    renderer.apply(TransportCommand::Seek(-1_000));
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Playing);
    assert_eq!(snap.song_position_frames, -PREROLL);
}

#[test]
fn seek_au_dela_de_la_fin_passe_a_ended_a_la_fin_du_mix() {
    let mut renderer = renderer_charge(64);
    renderer.apply(TransportCommand::Play);
    rendre(&mut renderer, PREROLL as usize + 20);
    renderer.apply(TransportCommand::Seek(1_000));
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Ended);
    assert_eq!(snap.song_position_frames, 64);

    let out = rendre(&mut renderer, 4);
    assert!(out.iter().all(|&s| s == 0.0), "Ended doit être silencieux");
}

#[test]
fn seek_en_arriere_depuis_ended_relance_la_lecture() {
    let mut renderer = renderer_charge(4);
    renderer.apply(TransportCommand::Play);
    rendre(&mut renderer, PREROLL as usize + 10);
    assert_eq!(renderer.snapshot().state, TransportState::Ended);

    renderer.apply(TransportCommand::Seek(1));
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Playing);
    assert_eq!(snap.song_position_frames, 1);

    let out = rendre(&mut renderer, 3);
    // Frames 1 à 3 du Mix, puis Ended.
    assert!(out.iter().all(|&s| s != 0.0));
    assert_eq!(renderer.snapshot().state, TransportState::Ended);
}

#[test]
fn seek_en_pause_reste_en_pause_et_play_reprend_a_la_cible() {
    let mut renderer = renderer_charge(64);
    renderer.apply(TransportCommand::Play);
    rendre(&mut renderer, PREROLL as usize + 20);
    renderer.apply(TransportCommand::Pause);
    renderer.apply(TransportCommand::Seek(7));
    rendre(&mut renderer, 5);
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Paused);
    assert_eq!(snap.song_position_frames, 7);

    renderer.apply(TransportCommand::Play);
    rendre(&mut renderer, 2);
    assert_eq!(renderer.snapshot().song_position_frames, 9);
}

#[test]
fn les_commandes_redondantes_ou_sans_objet_sont_sans_effet() {
    // Play en lecture : pas de réancrage.
    let mut renderer = renderer_charge(64);
    renderer.apply(TransportCommand::Play);
    rendre(&mut renderer, 3);
    renderer.apply(TransportCommand::Play);
    assert_eq!(renderer.snapshot().song_position_frames, -PREROLL + 3);

    // Pause en pause : la position reste figée.
    renderer.apply(TransportCommand::Pause);
    rendre(&mut renderer, 4);
    renderer.apply(TransportCommand::Pause);
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Paused);
    assert_eq!(snap.song_position_frames, -PREROLL + 3);

    // Pause à l'arrêt : reste arrêté.
    let mut arrete = renderer_charge(64);
    arrete.apply(TransportCommand::Pause);
    assert_eq!(arrete.snapshot().state, TransportState::Stopped);

    // Play et Pause en Ended : restent en Ended.
    let mut fini = renderer_charge(4);
    fini.apply(TransportCommand::Play);
    rendre(&mut fini, PREROLL as usize + 10);
    fini.apply(TransportCommand::Play);
    fini.apply(TransportCommand::Pause);
    assert_eq!(fini.snapshot().state, TransportState::Ended);
    assert_eq!(fini.snapshot().song_position_frames, 4);
}

#[test]
fn sans_mix_charge_les_commandes_sont_sans_effet() {
    let mut renderer = Renderer::new(RendererConfig {
        preroll_frames: PREROLL,
        ..RendererConfig::default()
    });
    renderer.apply(TransportCommand::Play);
    renderer.apply(TransportCommand::Seek(5));
    renderer.apply(TransportCommand::Pause);
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Stopped);
    assert_eq!(snap.song_position_frames, -PREROLL);
}

#[test]
fn seek_a_l_arret_deplace_la_position_sans_lancer_la_lecture() {
    let mut renderer = renderer_charge(64);
    renderer.apply(TransportCommand::Seek(10));
    rendre(&mut renderer, 3);
    let snap = renderer.snapshot();
    assert_eq!(snap.state, TransportState::Stopped);
    assert_eq!(snap.song_position_frames, 10);
}
