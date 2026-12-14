//! Un Mix natif minimal, partagé par les tests de l'import MIDI.

use std::fs;
use std::path::Path;

use flacenc::component::BitRepr;
use flacenc::error::Verify;

const SAMPLE_RATE: usize = 48_000;
const BITS: usize = 16;
/// Taille des blocs FLAC : 0,1 s, diviseur de toute durée en secondes entières.
const BLOCK_FRAMES: usize = 4_800;

/// Écrit dans `mix` trois Stems FLAC stéréo silencieux de `secondes` s, à 48 kHz.
pub fn stems_silencieux(mix: &Path, secondes: usize) {
    let echantillons = vec![0i32; secondes * SAMPLE_RATE * 2];
    let mut config = flacenc::config::Encoder::default();
    config.block_size = BLOCK_FRAMES;
    let config = config.into_verified().expect("configuration flacenc");
    let source = flacenc::source::MemSource::from_samples(&echantillons, 2, BITS, SAMPLE_RATE);
    let flux = flacenc::encode_with_fixed_block_size(&config, source, config.block_size)
        .expect("encodage FLAC");
    let mut sink = flacenc::bitsink::ByteSink::new();
    flux.write(&mut sink).expect("sérialisation FLAC");
    for stem in ["green.flac", "blue.flac", "red.flac"] {
        fs::write(mix.join(stem), sink.as_slice()).unwrap();
    }
}
