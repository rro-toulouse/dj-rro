//! Deck (engine.md §3.3) : tête de lecture d'un Stem Green ou Blue. Le Stem Red n'a pas de Deck.
//!
//! Scratch (engine.md §3.3, ADR 0003) : varispeed sur le Stem, vitesse lissée par un passe-bas du
//! premier ordre, lecture par interpolation Hermite cubique (Catmull-Rom), arrière comprise.

use crate::mix::{Stem, CHANNELS};

/// Mode d'un Deck. `Rewind` arrive en M5.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeckMode {
    /// Le Deck suit exactement la Song Position, à vitesse 1,0.
    Play,
    /// La platine pilote le Deck (Scratch Zone de la Lane, bouton de la Lane maintenu).
    Scratch,
}

/// Réglages du Scratch.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScratchConfig {
    /// Platter Speed, en tours/s, qui donne une vitesse de lecture de 1,0. 0,4 tour/s par défaut,
    /// retenu à l'écoute avec la platine Wii (#74) : un geste de main naturel donne la vitesse
    /// normale, alors que 33⅓ tours/min (0,5556) demandait des gestes trop amples.
    pub reference_speed: f32,
    /// Constante de temps du passe-bas sur la vitesse du Deck, en secondes (0 = sans lissage).
    /// 20 ms par défaut, retenu à l'écoute (#74).
    pub smoothing_s: f32,
    /// Durée du fondu enchaîné à la sortie du Scratch, en secondes (0 = saut net).
    pub exit_fade_s: f32,
}

impl Default for ScratchConfig {
    fn default() -> Self {
        Self {
            reference_speed: 0.4,
            smoothing_s: 0.020,
            exit_fade_s: 0.005,
        }
    }
}

impl ScratchConfig {
    /// Coefficient du passe-bas par frame : `1 − e^(−1 / (τ · fs))`, 1 sans lissage.
    pub(crate) fn smoothing_alpha(&self, sample_rate: u32) -> f64 {
        let frames = f64::from(self.smoothing_s) * f64::from(sample_rate);
        if frames > 0.0 {
            1.0 - (-1.0 / frames).exp()
        } else {
            1.0
        }
    }
}

/// État publié d'un Deck dans le snapshot.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DeckState {
    pub mode: DeckMode,
    /// Position entendue de la tête de lecture, en frames à 48 kHz ; en `Play`, égale à la
    /// Song Position publiée.
    pub position_frames: f64,
    /// Vitesse de lecture lissée (1,0 en `Play`, négative en lecture arrière).
    pub rate: f64,
}

/// Tête scratchée qui s'efface après la sortie du Scratch : elle continue à sa dernière vitesse.
#[derive(Debug, Clone, Copy, PartialEq)]
struct FadeOut {
    position: f64,
    rate: f64,
    /// Frames de fondu restantes, et durée totale.
    remaining: u32,
    total: u32,
}

/// Tête de lecture : `position` est la prochaine frame à lire.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Deck {
    position: f64,
    rate: f64,
    /// Vitesse visée pendant un Scratch, et coefficient du passe-bas.
    target_rate: f64,
    alpha: f64,
    mode: DeckMode,
    /// Fondu enchaîné en cours depuis la dernière sortie du Scratch.
    fade_out: Option<FadeOut>,
}

impl Deck {
    pub(crate) fn new(position: i64) -> Self {
        Self {
            position: position as f64,
            rate: 1.0,
            target_rate: 1.0,
            alpha: 1.0,
            mode: DeckMode::Play,
            fade_out: None,
        }
    }

    pub(crate) fn mode(&self) -> DeckMode {
        self.mode
    }

    /// En `Play`, recale le Deck sur la Song Position.
    pub(crate) fn follow(&mut self, song_position: i64) {
        if self.mode == DeckMode::Play {
            self.position = song_position as f64;
            self.rate = 1.0;
        }
    }

    /// Engage ou poursuit un Scratch vers `target_rate`. À l'entrée, le Deck part de sa position
    /// et de sa vitesse courantes : pas de saut.
    pub(crate) fn scratch(&mut self, target_rate: f64, alpha: f64) {
        self.mode = DeckMode::Scratch;
        self.target_rate = target_rate;
        self.alpha = alpha;
    }

    /// Quitte le Scratch : retour en `Play` à la Song Position, avec un fondu enchaîné linéaire
    /// de `fade_frames` frames depuis la tête scratchée (0 = saut net).
    pub(crate) fn release(&mut self, song_position: i64, fade_frames: u32) {
        if fade_frames > 0 {
            self.fade_out = Some(FadeOut {
                position: self.position,
                rate: self.rate,
                remaining: fade_frames,
                total: fade_frames,
            });
        }
        self.mode = DeckMode::Play;
        self.follow(song_position);
    }

    /// Lit la frame courante de `stem` (silence hors du Stem), mêlée à la tête qui s'efface
    /// pendant un fondu de sortie, puis avance.
    pub(crate) fn next_frame(&mut self, stem: &Stem) -> [f32; CHANNELS] {
        let frame = self.next_head_frame(stem);
        let Some(fade) = self.fade_out.as_mut() else {
            return frame;
        };
        // Poids de la tête sortante : 1 à la première frame, puis décroissance linéaire.
        let old_weight = fade.remaining as f32 / fade.total as f32;
        let old = read_interpolated(stem, fade.position);
        fade.position += fade.rate;
        fade.remaining -= 1;
        if fade.remaining == 0 {
            self.fade_out = None;
        }
        let mut mixed = [0.0; CHANNELS];
        for c in 0..CHANNELS {
            mixed[c] = old[c] * old_weight + frame[c] * (1.0 - old_weight);
        }
        mixed
    }

    fn next_head_frame(&mut self, stem: &Stem) -> [f32; CHANNELS] {
        match self.mode {
            DeckMode::Play => {
                // Position entière : lecture exacte, sans interpolation.
                let frame = read_frame(stem, self.position as i64);
                self.position += 1.0;
                frame
            }
            DeckMode::Scratch => {
                self.rate += self.alpha * (self.target_rate - self.rate);
                let frame = read_interpolated(stem, self.position);
                self.position += self.rate;
                frame
            }
        }
    }

    /// État publié, décalé de `offset` frames (latence de sortie), comme la Song Position.
    pub(crate) fn state(&self, offset: i64) -> DeckState {
        DeckState {
            mode: self.mode,
            position_frames: self.position + offset as f64,
            rate: self.rate,
        }
    }
}

/// Frame `index` du Stem, silence hors du Stem.
fn read_frame(stem: &Stem, index: i64) -> [f32; CHANNELS] {
    let mut frame = [0.0; CHANNELS];
    if index >= 0 && (index as usize) < stem.frames() {
        let start = index as usize * CHANNELS;
        frame.copy_from_slice(&stem.samples()[start..start + CHANNELS]);
    }
    frame
}

/// Interpolation Hermite cubique (Catmull-Rom) à la position `position`, silence hors du Stem.
/// À une position entière, le résultat est exactement l'échantillon.
pub(crate) fn read_interpolated(stem: &Stem, position: f64) -> [f32; CHANNELS] {
    let base = position.floor();
    let t = (position - base) as f32;
    let i = base as i64;
    let (p0, p1, p2, p3) = (
        read_frame(stem, i - 1),
        read_frame(stem, i),
        read_frame(stem, i + 1),
        read_frame(stem, i + 2),
    );
    let mut frame = [0.0; CHANNELS];
    for c in 0..CHANNELS {
        let c1 = 0.5 * (p2[c] - p0[c]);
        let c2 = p0[c] - 2.5 * p1[c] + 2.0 * p2[c] - 0.5 * p3[c];
        let c3 = 0.5 * (p3[c] - p0[c]) + 1.5 * (p1[c] - p2[c]);
        frame[c] = p1[c] + t * (c1 + t * (c2 + t * c3));
    }
    frame
}
