//! Seam : golden `transport` (PRD M1, CA-9) : Pré-roll, lecture, pause, reprise, seek en arrière, fin.
//!
//! Régénérer la référence : `RRO_UPDATE_GOLDEN=1 cargo nextest run -p rro-adapters`
//! (à signaler dans la PR, CLAUDE.md).

use std::path::PathBuf;

use rro_adapters::{golden, wav, NativeMixSource, OfflineBackend, Script, SymphoniaDecoder};
use rro_core::ports::{AudioBackend, MixSource};
use rro_core::{Renderer, RendererConfig, TransportState};

fn golden_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden")
}

#[test]
fn le_script_de_transport_rejoue_le_golden() {
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&golden_dir().join("mixes/sinus-3-lanes"), None)
        .expect("chargement");
    let script = Script::parse(
        &std::fs::read_to_string(golden_dir().join("transport/script.json")).expect("script"),
    )
    .expect("script valide");

    let mut renderer = Renderer::new(RendererConfig::default());
    renderer.load(mix);
    let mut backend = OfflineBackend::new(128);
    backend.start(renderer).expect("démarrage");
    let rendu = backend
        .render_script(&script, 60 * 48_000)
        .expect("le script doit se terminer");

    // Pause appliquée à 150 016 (Song Position 54 016), reprise à 198 016, seek appliqué à 250 112
    // vers 24 000 : il reste 168 000 frames de Mix, Ended à 418 112, au milieu du bloc qui finit à 418 176.
    assert_eq!(rendu.len(), 418_176 * 2);
    let snap = backend.renderer().expect("renderer").snapshot();
    assert_eq!(snap.state, TransportState::Ended);
    assert_eq!(snap.song_position_frames, 192_000);

    let attendu_chemin = golden_dir().join("transport/expected.wav");
    if std::env::var_os("RRO_UPDATE_GOLDEN").is_some() {
        wav::write(&attendu_chemin, &rendu).expect("écriture du golden");
    }
    let attendu = wav::read(&attendu_chemin).expect("lecture du golden");
    if let Err(ecart) = golden::compare(&rendu, &attendu) {
        panic!("golden transport : {ecart}");
    }
}
