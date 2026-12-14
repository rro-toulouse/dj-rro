//! Mix chargé en mémoire : trois Stems stéréo à 48 kHz, PCM `f32` entrelacé.

use crate::Timeline;

/// Nombre de canaux d'un Stem (stéréo entrelacé).
pub const CHANNELS: usize = 2;

/// Audio d'une Lane, de la durée du Mix : échantillons stéréo entrelacés (`L, R, L, R…`).
#[derive(Debug, Clone, PartialEq)]
pub struct Stem {
    samples: Vec<f32>,
}

impl Stem {
    /// Construit un Stem à partir d'échantillons stéréo entrelacés.
    pub fn from_interleaved(samples: Vec<f32>) -> Self {
        Self { samples }
    }

    /// Durée du Stem en frames.
    pub fn frames(&self) -> usize {
        self.samples.len() / CHANNELS
    }

    /// Échantillons stéréo entrelacés.
    pub fn samples(&self) -> &[f32] {
        &self.samples
    }
}

/// Unité jouable : un Stem par Lane (Green, Blue, Red), la Timeline du Chart chargé, et les
/// samples freestyle que ce Chart utilise.
#[derive(Debug, Clone, PartialEq)]
pub struct Mix {
    green: Stem,
    blue: Stem,
    red: Stem,
    /// En boîte : la Timeline grossit avec le Chart, et un `Mix` circule par valeur dans les files
    /// (`Controller::submit`). Construit au chargement, jamais sur le thread audio.
    timeline: Box<Timeline>,
    /// Samples freestyle visés par les Zones de sample, par numéro (`samples/NN.wav`).
    samples: Vec<(u8, Stem)>,
}

impl Mix {
    /// Mix sans Chart : sa Timeline est vide.
    pub fn new(green: Stem, blue: Stem, red: Stem) -> Self {
        Self {
            green,
            blue,
            red,
            timeline: Box::default(),
            samples: Vec::new(),
        }
    }

    /// Le même Mix, avec la Timeline d'un Chart.
    pub fn with_timeline(self, timeline: Timeline) -> Self {
        Self {
            timeline: Box::new(timeline),
            ..self
        }
    }

    /// Le même Mix, avec ses samples freestyle, décodés au chargement.
    pub fn with_samples(self, samples: Vec<(u8, Stem)>) -> Self {
        Self { samples, ..self }
    }

    /// Sample freestyle numéro `n`, s'il a été chargé.
    pub fn sample(&self, n: u8) -> Option<&Stem> {
        self.samples.iter().find(|(k, _)| *k == n).map(|(_, s)| s)
    }

    pub fn timeline(&self) -> &Timeline {
        &self.timeline
    }

    pub fn green(&self) -> &Stem {
        &self.green
    }

    pub fn blue(&self) -> &Stem {
        &self.blue
    }

    pub fn red(&self) -> &Stem {
        &self.red
    }

    /// Durée du Mix en frames (celle des Stems).
    pub fn frames(&self) -> usize {
        self.green.frames()
    }
}
