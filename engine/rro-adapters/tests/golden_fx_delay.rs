//! Seam : golden `fx-delay` (PRD M5b, #104, CA-6) sur le Mix `fx`, Chart `expert`, banque
//! d'effets du moteur.
//!
//! Song Position = 7,5 s + Output Clock. Le premier état du dial (0,5) sert de référence. Dans la
//! Zone Delay Red (8 à 10 s), chaque clic du Red produit ses échos tous les 1/4 de temps : feedback
//! 0,45 (paramètre 0,5) jusqu'à 9 s, puis 0,9 (paramètre 1, en deux crans de dial). Saut à 10,5 s
//! vers 11,9 s, puis fin du Mix.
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
fn le_script_de_delay_rejoue_le_golden() {
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&golden_dir().join("mixes/fx"), Some(Difficulty::Expert))
        .expect("chargement");
    let script = Script::parse(
        &std::fs::read_to_string(golden_dir().join("fx-delay/script.json")).expect("script"),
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

    let attendu_chemin = golden_dir().join("fx-delay/expected.wav");
    if std::env::var_os("RRO_UPDATE_GOLDEN").is_some() {
        wav::write(&attendu_chemin, &rendu).expect("écriture du golden");
    }
    let attendu = wav::read(&attendu_chemin).expect("lecture du golden");
    if let Err(ecart) = golden::compare(&rendu, &attendu) {
        panic!("golden fx-delay : {ecart}");
    }
}
