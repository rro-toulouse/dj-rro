//! Seam : état des Decks Green et Blue dans le snapshot (PRD M4, #69).
//!
//! En mode `Play`, un Deck suit exactement la Song Position : sa position publiée est égale à
//! `song_position_frames`, décalage de latence compris.

use rro_core::{
    DeckMode, Mix, Renderer, RendererConfig, Snapshot, Stem, TransportCommand, TransportState,
};

const PREROLL: i64 = 480;
const MIX_FRAMES: usize = 4_800;

fn renderer() -> Renderer {
    let stem = || Stem::from_interleaved(vec![0.1; MIX_FRAMES * 2]);
    let mut renderer = Renderer::new(RendererConfig {
        preroll_frames: PREROLL,
        ..RendererConfig::default()
    });
    renderer.load(Mix::new(stem(), stem(), stem()));
    renderer
}

fn rendre(renderer: &mut Renderer, frames: usize) {
    let mut out = vec![0.0; frames * 2];
    renderer.render(&mut out);
}

/// Les deux Decks sont en `Play`, à la Song Position publiée.
fn assert_decks_suivent(snap: &Snapshot, contexte: &str) {
    for (nom, deck) in [("Green", snap.green_deck), ("Blue", snap.blue_deck)] {
        assert_eq!(deck.mode, DeckMode::Play, "{contexte} : Deck {nom}");
        assert_eq!(
            deck.position_frames, snap.song_position_frames as f64,
            "{contexte} : Deck {nom}"
        );
    }
}

#[test]
fn au_chargement_les_decks_sont_en_play_au_debut_du_preroll() {
    let snap = renderer().snapshot();
    assert_eq!(snap.song_position_frames, -PREROLL);
    assert_decks_suivent(&snap, "chargement");
}

#[test]
fn en_lecture_les_decks_suivent_la_song_position() {
    let mut r = renderer();
    r.apply(TransportCommand::Play);
    for _ in 0..8 {
        rendre(&mut r, 128);
        assert_decks_suivent(&r.snapshot(), "lecture");
    }
    assert!(r.snapshot().song_position_frames > 0);
}

#[test]
fn apres_un_seek_les_decks_suivent_la_song_position() {
    let mut r = renderer();
    r.apply(TransportCommand::Seek(1_000));
    assert_decks_suivent(&r.snapshot(), "seek à l'arrêt");
    r.apply(TransportCommand::Play);
    rendre(&mut r, 128);
    r.apply(TransportCommand::Seek(3_000));
    rendre(&mut r, 128);
    let snap = r.snapshot();
    assert_eq!(snap.song_position_frames, 3_128);
    assert_decks_suivent(&snap, "seek en lecture");
}

#[test]
fn en_pause_et_a_la_reprise_les_decks_suivent_la_song_position() {
    let mut r = renderer();
    r.apply(TransportCommand::Play);
    rendre(&mut r, 1_000);
    r.apply(TransportCommand::Pause);
    rendre(&mut r, 256);
    assert_decks_suivent(&r.snapshot(), "pause");
    r.apply(TransportCommand::Play);
    rendre(&mut r, 128);
    assert_decks_suivent(&r.snapshot(), "reprise");
}

#[test]
fn a_la_fin_du_mix_les_decks_sont_a_la_fin() {
    let mut r = renderer();
    r.apply(TransportCommand::Seek(MIX_FRAMES as i64 - 100));
    r.apply(TransportCommand::Play);
    rendre(&mut r, 256);
    let snap = r.snapshot();
    assert_eq!(snap.state, TransportState::Ended);
    assert_eq!(snap.song_position_frames, MIX_FRAMES as i64);
    assert_decks_suivent(&snap, "fin");
}

#[test]
fn avec_une_latence_de_sortie_les_decks_publient_la_position_entendue() {
    let mut r = renderer();
    r.set_output_latency_frames(256);
    r.apply(TransportCommand::Play);
    rendre(&mut r, 1_024);
    let snap = r.snapshot();
    assert_eq!(snap.song_position_frames, -PREROLL + 1_024 - 256);
    assert_decks_suivent(&snap, "latence");
}
