//! Seam : golden `rewind` (PRD M5a, #88, CA-10) sur le Mix `chart`, Chart `expert`.
//!
//! Song Position = 7 s + Output Clock. Rewind à 9 s : moins de 2 s après le Drop (8 s), donc
//! retour à l'Intro (0 s). Effet de 600 ms (les trois Stems en arrière, de −1 à −4), saut à 0 s
//! (Output Clock 124 800), puis Override Rewind pendant 3 s : le Crossfader suit la cible du
//! Chart (centre avant 2 s, Green de 2 s à 3 s), puis revient au joueur (centre). Saut à 15,8 s
//! pour finir le Mix.
//!
//! Régénérer la référence : `RRO_UPDATE_GOLDEN=1 cargo nextest run -p rro-adapters`
//! (à signaler dans la PR, CLAUDE.md).

use std::path::PathBuf;

use rro_adapters::{golden, wav, NativeMixSource, OfflineBackend, Script, SymphoniaDecoder};
use rro_core::ports::{AudioBackend, MixSource};
use rro_core::{Difficulty, Renderer, RendererConfig, TransportState};

fn golden_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden")
}

#[test]
fn le_script_de_rewind_rejoue_le_golden() {
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&golden_dir().join("mixes/chart"), Some(Difficulty::Expert))
        .expect("chargement");
    let script = Script::parse(
        &std::fs::read_to_string(golden_dir().join("rewind/script.json")).expect("script"),
    )
    .expect("script valide");

    let mut renderer = Renderer::new(RendererConfig::default());
    renderer.load(mix);
    let mut backend = OfflineBackend::new(128);
    backend.start(renderer).expect("démarrage");
    let rendu = backend
        .render_script(&script, 60 * 48_000)
        .expect("le script doit se terminer");

    // Dernier saut à 292 864 frames vers 15,8 s : 0,2 s (9 600 frames) jusqu'à la fin du Mix,
    // qui tombe pile en fin de bloc.
    assert_eq!(rendu.len(), 302_464 * 2);
    let snap = backend.renderer().expect("renderer").snapshot();
    assert_eq!(snap.state, TransportState::Ended);

    let attendu_chemin = golden_dir().join("rewind/expected.wav");
    if std::env::var_os("RRO_UPDATE_GOLDEN").is_some() {
        wav::write(&attendu_chemin, &rendu).expect("écriture du golden");
    }
    let attendu = wav::read(&attendu_chemin).expect("lecture du golden");
    if let Err(ecart) = golden::compare(&rendu, &attendu) {
        panic!("golden rewind : {ecart}");
    }
}
