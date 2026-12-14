//! Lecture et écriture des WAV du moteur : 48 kHz, stéréo, float 32 bits.

use std::path::Path;

use rro_core::{CHANNELS, SAMPLE_RATE};

fn spec() -> hound::WavSpec {
    hound::WavSpec {
        channels: CHANNELS as u16,
        sample_rate: SAMPLE_RATE,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    }
}

/// Écrit un PCM stéréo entrelacé. Crée le dossier parent si besoin.
pub fn write(path: &Path, samples: &[f32]) -> Result<(), hound::Error> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut writer = hound::WavWriter::create(path, spec())?;
    for &s in samples {
        writer.write_sample(s)?;
    }
    writer.finalize()
}

/// Lit un WAV au format du moteur ; refuse tout autre format.
pub fn read(path: &Path) -> Result<Vec<f32>, hound::Error> {
    let mut reader = hound::WavReader::open(path)?;
    if reader.spec() != spec() {
        return Err(hound::Error::Unsupported);
    }
    reader.samples::<f32>().collect()
}
