//! Seam : golden `fx-beatroll` (PRD M5b, #103, CA-5) sur le Mix `fx`, Chart `expert`, banque
//! d'effets du moteur.
//!
//! Song Position = 4,5 s + Output Clock ; Crossfader tout au Blue. Le premier état du dial (0,5)
//! sert de référence. Dans la Zone BeatRoll Blue (5 à 7 s), le paramètre passe par les quatre
//! crans : 0,5 (1/16 de temps) jusqu'à 5,5 s, 0,4 (1/8) jusqu'à 6 s, 0,15 (1/4) jusqu'à 6,5 s,
//! puis 0,85 (1/32). Saut à 7,5 s vers 11,9 s, puis fin du Mix.
//!
//! Régénérer la référence : `RRO_UPDATE_GOLDEN=1 cargo nextest run -p rro-adapters`
//! (à signaler dans la PR, CLAUDE.md).

use std::path::PathBuf;

use rro_adapters::{golden, wav, NativeMixSource, OfflineBackend, Script, SymphoniaDecoder};
use rro_core::ports::{AudioBackend, MixSource};
use rro_core::{channel_with_effects, Difficulty, RendererConfig, TransportState};

fn golden_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden")
}

#[test]
fn le_script_de_beatroll_rejoue_le_golden() {
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&golden_dir().join("mixes/fx"), Some(Difficulty::Expert))
        .expect("chargement");
    let script = Script::parse(
        &std::fs::read_to_string(golden_dir().join("fx-beatroll/script.json")).expect("script"),
    )
    .expect("script valide");

    // Le Controller n'est pas utilisé : le script pilote le Renderer directement.
    let (_controller, mut renderer) =
        channel_with_effects(RendererConfig::default(), rro_adapters::effects::bank());
    renderer.load(mix);
    let mut backend = OfflineBackend::new(128);
    backend.start(renderer).expect("démarrage");
    let rendu = backend
        .render_script(&script, 60 * 48_000)
        .expect("le script doit se terminer");

    // Saut à 144 000 frames vers 11,9 s : 0,1 s (4 800 frames) jusqu'à la fin du Mix, terminée
    // dans le bloc qui s'achève à 148 864.
    assert_eq!(rendu.len(), 148_864 * 2);
    let snap = backend.renderer().expect("renderer").snapshot();
    assert_eq!(snap.state, TransportState::Ended);

    let attendu_chemin = golden_dir().join("fx-beatroll/expected.wav");
    if std::env::var_os("RRO_UPDATE_GOLDEN").is_some() {
        wav::write(&attendu_chemin, &rendu).expect("écriture du golden");
    }
    let attendu = wav::read(&attendu_chemin).expect("lecture du golden");
    if let Err(ecart) = golden::compare(&rendu, &attendu) {
        panic!("golden fx-beatroll : {ecart}");
    }
}
