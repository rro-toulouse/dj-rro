//! Seam : `NativeMixSource` + `SymphoniaDecoder` sur le Mix de référence commité (PRD M1, CA-1).

use std::path::PathBuf;

use rro_adapters::{NativeMixSource, SymphoniaDecoder};
use rro_core::ports::MixSource;

fn mix_de_reference() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden/mixes/sinus-3-lanes")
}

#[test]
fn le_mix_de_reference_se_charge_en_trois_stems_stereo_de_4_s() {
    let source = NativeMixSource::new(SymphoniaDecoder);
    let mix = source.load(&mix_de_reference(), None).expect("chargement");

    assert_eq!(mix.frames(), 4 * 48_000);
    for stem in [mix.green(), mix.blue(), mix.red()] {
        assert_eq!(stem.frames(), 4 * 48_000);
        assert_eq!(stem.samples().len(), 4 * 48_000 * 2);
    }
}

#[test]
fn chaque_stem_porte_la_signature_de_sa_lane() {
    let mix = NativeMixSource::new(SymphoniaDecoder)
        .load(&mix_de_reference(), None)
        .expect("chargement");

    // Green : sinus 440 Hz d'amplitude 0,25 ; au quart de période (n = 48000 / 1760), crête ≈ 0,25.
    let crete = |s: &[f32]| s.iter().fold(0.0f32, |m, &v| m.max(v.abs()));
    assert!((crete(mix.green().samples()) - 0.25).abs() < 1e-3);
    assert!((crete(mix.blue().samples()) - 0.25).abs() < 1e-3);
    // Red : clic de 0,5 sur la première frame, silence au milieu d'un temps.
    assert!((mix.red().samples()[0] - 0.5).abs() < 1e-4);
    assert_eq!(mix.red().samples()[2 * 12_000], 0.0);
    // L = R.
    let g = mix.green().samples();
    assert_eq!(g[200], g[201]);
}
