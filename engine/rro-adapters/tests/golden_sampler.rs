//! Seam : golden `sampler` (PRD M5b, #105, CA-7) sur le Mix `fx`, Chart `expert` : Zone de sample
//! Red (sample 1, salve de 200 ms à 880 Hz) de 2 à 3 s. Double-croche : 6 000 frames (120 BPM).
//!
//! Song Position = 1,5 s + Output Clock. Appui Red traité à 2,1 s (100 800) : départ à la
//! double-croche suivante, 2,125 s (102 000). Relance traitée à 105 536 : départ à 2,25 s
//! (108 000), l'ancienne voix s'efface en 5 ms. Appui à 3,199 s, hors de la Zone : rien. Saut à
//! 3,5 s vers 11,9 s, puis fin du Mix.
//!
//! Régénérer la référence : `RRO_UPDATE_GOLDEN=1 cargo nextest run -p rro-adapters`
//! (à signaler dans la PR, CLAUDE.md).

use std::path::PathBuf;

use rro_adapters::{golden, wav, NativeMixSource, OfflineBackend, Script, SymphoniaDecoder};
use rro_core::ports::{AudioBackend, MixSource};
use rro_core::{channel, Difficulty, RendererConfig, TransportState};

fn golden_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden")
}

#[test]
fn le_script_du_sampler_rejoue_le_golden() {
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&golden_dir().join("mixes/fx"), Some(Difficulty::Expert))
        .expect("chargement");
    let script = Script::parse(
        &std::fs::read_to_string(golden_dir().join("sampler/script.json")).expect("script"),
    )
    .expect("script valide");

    // Le Controller n'est pas utilisé : le script pilote le Renderer directement.
    let (_controller, mut renderer) = channel(RendererConfig::default());
    renderer.load(mix);
    let mut backend = OfflineBackend::new(128);
    backend.start(renderer).expect("démarrage");
    let rendu = backend
        .render_script(&script, 60 * 48_000)
        .expect("le script doit se terminer");

    // Saut à 96 000 frames vers 11,9 s : 0,1 s (4 800 frames) jusqu'à la fin du Mix, terminée
    // dans le bloc qui s'achève à 100 864.
    assert_eq!(rendu.len(), 100_864 * 2);
    let snap = backend.renderer().expect("renderer").snapshot();
    assert_eq!(snap.state, TransportState::Ended);

    let attendu_chemin = golden_dir().join("sampler/expected.wav");
    if std::env::var_os("RRO_UPDATE_GOLDEN").is_some() {
        wav::write(&attendu_chemin, &rendu).expect("écriture du golden");
    }
    let attendu = wav::read(&attendu_chemin).expect("lecture du golden");
    if let Err(ecart) = golden::compare(&rendu, &attendu) {
        panic!("golden sampler : {ecart}");
    }
}
