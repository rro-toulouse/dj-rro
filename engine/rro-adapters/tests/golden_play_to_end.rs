//! Seam : golden `play-to-end` de bout en bout (PRD M1, CA-9 partie positive).
//!
//! Régénérer la référence : `RRO_UPDATE_GOLDEN=1 cargo nextest run -p rro-adapters`
//! (à signaler dans la PR, CLAUDE.md).

use std::path::PathBuf;

use rro_adapters::{golden, wav, NativeMixSource, OfflineBackend, SymphoniaDecoder};
use rro_core::ports::{AudioBackend, MixSource};
use rro_core::{Renderer, RendererConfig, TransportCommand, TransportState};

fn golden_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden")
}

#[test]
fn lecture_du_mix_de_reference_du_preroll_jusqu_a_la_fin() {
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&golden_dir().join("mixes/sinus-3-lanes"), None)
        .expect("chargement");

    let mut renderer = Renderer::new(RendererConfig::default());
    renderer.load(mix);
    renderer.apply(TransportCommand::Play);
    let mut backend = OfflineBackend::new(128);
    backend.start(renderer).expect("démarrage");
    let rendu = backend
        .render_until_ended(60 * 48_000)
        .expect("le Mix doit se terminer");

    // 2 s de Pré-roll + 4 s de Mix.
    assert_eq!(rendu.len(), 6 * 48_000 * 2);
    assert_eq!(
        backend.renderer().expect("renderer").snapshot().state,
        TransportState::Ended
    );

    let attendu_chemin = golden_dir().join("play-to-end/expected.wav");
    if std::env::var_os("RRO_UPDATE_GOLDEN").is_some() {
        wav::write(&attendu_chemin, &rendu).expect("écriture du golden");
    }
    let attendu = wav::read(&attendu_chemin).expect("lecture du golden");
    if let Err(ecart) = golden::compare(&rendu, &attendu) {
        panic!("golden play-to-end : {ecart}");
    }
}
