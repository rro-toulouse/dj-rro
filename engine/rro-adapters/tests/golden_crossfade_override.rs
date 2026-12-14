//! Seam : golden `crossfade-override` (PRD M2, CA-9) : joueur à +1, Override au centre activé puis libéré, transitions lissées.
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
fn le_script_d_override_rejoue_le_golden() {
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&golden_dir().join("mixes/sinus-3-lanes"), None)
        .expect("chargement");
    let script = Script::parse(
        &std::fs::read_to_string(golden_dir().join("crossfade-override/script.json"))
            .expect("script"),
    )
    .expect("script valide");

    let mut renderer = Renderer::new(RendererConfig::default());
    renderer.load(mix);
    let mut backend = OfflineBackend::new(128);
    backend.start(renderer).expect("démarrage");
    let rendu = backend
        .render_script(&script, 60 * 48_000)
        .expect("le script doit se terminer");

    // Commandes alignées sur les blocs de 128 frames : appliquées exactement à leur `at`.
    // 2 s de Pré-roll + 4 s de Mix ; Ended en fin de bloc.
    assert_eq!(rendu.len(), 288_000 * 2);
    let snap = backend.renderer().expect("renderer").snapshot();
    assert_eq!(snap.state, TransportState::Ended);

    let attendu_chemin = golden_dir().join("crossfade-override/expected.wav");
    if std::env::var_os("RRO_UPDATE_GOLDEN").is_some() {
        wav::write(&attendu_chemin, &rendu).expect("écriture du golden");
    }
    let attendu = wav::read(&attendu_chemin).expect("lecture du golden");
    if let Err(ecart) = golden::compare(&rendu, &attendu) {
        panic!("golden crossfade-override : {ecart}");
    }
}
