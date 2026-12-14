//! Seam : golden `euphoria` (PRD M5a, #86, CA-10) sur le Mix `chart`, Chart `expert`.
//!
//! Song Position = 1 s + Output Clock. Le joueur tient le Crossfader à −1 (Green).
//! - Euphoria de 3 s à 7 s : rien ne change à 3 s (la dernière Note, à 2 s, est déjà Green),
//!   puis la Note Blue de 4 s amène le Crossfader à +1 et la Note centre de 6 s le ramène à 0 ;
//!   à 7 s, l'Euphoria s'arrête et le Crossfader revient au joueur.
//! - Saut à 10,5 s : centre forcé de 11 s à 12 s, puis retour à −1.
//! - Saut à 15,8 s : fin du Mix à 16 s.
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
fn le_script_d_euphoria_rejoue_le_golden() {
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&golden_dir().join("mixes/chart"), Some(Difficulty::Expert))
        .expect("chargement");
    let script = Script::parse(
        &std::fs::read_to_string(golden_dir().join("euphoria/script.json")).expect("script"),
    )
    .expect("script valide");

    let mut renderer = Renderer::new(RendererConfig::default());
    renderer.load(mix);
    let mut backend = OfflineBackend::new(128);
    backend.start(renderer).expect("démarrage");
    let rendu = backend
        .render_script(&script, 60 * 48_000)
        .expect("le script doit se terminer");

    // Dernier saut à 408 064 frames (Song Position 12,5 s) vers 15,8 s : 0,2 s (9 600 frames)
    // jusqu'à la fin du Mix, qui tombe pile en fin de bloc.
    assert_eq!(rendu.len(), 417_664 * 2);
    let snap = backend.renderer().expect("renderer").snapshot();
    assert_eq!(snap.state, TransportState::Ended);

    let attendu_chemin = golden_dir().join("euphoria/expected.wav");
    if std::env::var_os("RRO_UPDATE_GOLDEN").is_some() {
        wav::write(&attendu_chemin, &rendu).expect("écriture du golden");
    }
    let attendu = wav::read(&attendu_chemin).expect("lecture du golden");
    if let Err(ecart) = golden::compare(&rendu, &attendu) {
        panic!("golden euphoria : {ecart}");
    }
}
