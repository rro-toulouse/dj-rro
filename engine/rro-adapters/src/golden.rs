//! Comparaison d'un rendu à un golden WAV (WORKFLOW §3.1, PRD M1).
//!
//! PCM stéréo entrelacé à 48 kHz, comparé par blocs de [`BLOCK_FRAMES`] frames : la RMS de la
//! différence doit rester sous [`THRESHOLD_DBFS`] sur chaque bloc.

use rro_core::{CHANNELS, SAMPLE_RATE};

/// Taille d'un bloc de comparaison, en frames.
pub const BLOCK_FRAMES: usize = 1024;

/// Seuil de RMS de la différence par bloc.
pub const THRESHOLD_DBFS: f64 = -80.0;

#[derive(Debug, Clone, PartialEq)]
pub enum Mismatch {
    Length {
        actual_frames: usize,
        expected_frames: usize,
    },
    /// Premier bloc dont la RMS de la différence dépasse le seuil.
    Block {
        index: usize,
        time_s: f64,
        rms_dbfs: f64,
    },
}

impl std::fmt::Display for Mismatch {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Mismatch::Length {
                actual_frames,
                expected_frames,
            } => write!(
                f,
                "durée différente : {actual_frames} frames obtenues, {expected_frames} attendues"
            ),
            Mismatch::Block {
                index,
                time_s,
                rms_dbfs,
            } => write!(
                f,
                "bloc {index} (t = {time_s:.4} s) : RMS de la différence {rms_dbfs:.1} dBFS > {THRESHOLD_DBFS} dBFS"
            ),
        }
    }
}

/// Compare `actual` à `expected`, deux PCM stéréo entrelacés.
pub fn compare(actual: &[f32], expected: &[f32]) -> Result<(), Mismatch> {
    if actual.len() != expected.len() {
        return Err(Mismatch::Length {
            actual_frames: actual.len() / CHANNELS,
            expected_frames: expected.len() / CHANNELS,
        });
    }
    for (index, rms_dbfs) in block_rms_dbfs(actual, expected).enumerate() {
        if rms_dbfs > THRESHOLD_DBFS {
            return Err(Mismatch::Block {
                index,
                time_s: block_time_s(index),
                rms_dbfs,
            });
        }
    }
    Ok(())
}

/// Le bloc dont la RMS de la différence est la plus forte : son index et cette RMS en dBFS.
/// `None` si les PCM sont vides.
pub fn worst_block(actual: &[f32], expected: &[f32]) -> Option<(usize, f64)> {
    block_rms_dbfs(actual, expected)
        .enumerate()
        .max_by(|(_, a), (_, b)| a.total_cmp(b))
}

/// Début du bloc `index`, en secondes.
pub fn block_time_s(index: usize) -> f64 {
    (index * BLOCK_FRAMES) as f64 / f64::from(SAMPLE_RATE)
}

/// La RMS de la différence de chaque bloc, en dBFS, sur la longueur commune des deux PCM.
fn block_rms_dbfs<'a>(actual: &'a [f32], expected: &'a [f32]) -> impl Iterator<Item = f64> + 'a {
    let block_samples = BLOCK_FRAMES * CHANNELS;
    actual
        .chunks(block_samples)
        .zip(expected.chunks(block_samples))
        .map(|(a, e)| {
            let sum_sq: f64 = a
                .iter()
                .zip(e)
                .map(|(&x, &y)| {
                    let d = f64::from(x) - f64::from(y);
                    d * d
                })
                .sum();
            let rms = (sum_sq / a.len() as f64).sqrt();
            20.0 * rms.max(f64::MIN_POSITIVE).log10()
        })
}
