//! Seam : golden `scratch` (PRD M4, CA-9) sur le Mix `scratch`, Chart `expert`.
//!
//! Song Position = 1,5 s + Output Clock. Bouton Green maintenu dès le départ : le Scratch
//! s'engage à l'entrée de la Scratch Zone Green (2 s). Platter Speed : demi-vitesse, puis
//! arrière à vitesse 1 (2,5 s), arrêt (3 s), double vitesse (3,5 s) ; relâchement à 4 s, puis
//! saut à 11,5 s pour finir le Mix. Le Blue (440 Hz) joue tout du long, Crossfader au centre.
//! Platter Speeds exprimées pour la vitesse de référence par défaut (0,4 tour/s, #74) :
//! 0,2 = demi-vitesse, −0,4 = arrière à vitesse 1, 0,8 = double vitesse.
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
fn le_script_de_scratch_rejoue_le_golden() {
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(
            &golden_dir().join("mixes/scratch"),
            Some(Difficulty::Expert),
        )
        .expect("chargement");
    let script = Script::parse(
        &std::fs::read_to_string(golden_dir().join("scratch/script.json")).expect("script"),
    )
    .expect("script valide");

    let mut renderer = Renderer::new(RendererConfig::default());
    renderer.load(mix);
    let mut backend = OfflineBackend::new(128);
    backend.start(renderer).expect("démarrage");
    let rendu = backend
        .render_script(&script, 60 * 48_000)
        .expect("le script doit se terminer");

    // 144 000 frames, puis 0,5 s (24 000 frames) jusqu'à la fin du Mix, terminées en fin de bloc.
    assert_eq!(rendu.len(), 168_064 * 2);
    let snap = backend.renderer().expect("renderer").snapshot();
    assert_eq!(snap.state, TransportState::Ended);

    let attendu_chemin = golden_dir().join("scratch/expected.wav");
    if std::env::var_os("RRO_UPDATE_GOLDEN").is_some() {
        wav::write(&attendu_chemin, &rendu).expect("écriture du golden");
    }
    let attendu = wav::read(&attendu_chemin).expect("lecture du golden");
    if let Err(ecart) = golden::compare(&rendu, &attendu) {
        panic!("golden scratch : {ecart}");
    }
}
