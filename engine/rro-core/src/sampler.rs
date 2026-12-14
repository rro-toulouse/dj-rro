//! Sampler freestyle (engine.md §6) : dans une Zone de sample, le bouton de la Lane déclenche
//! le sample, quantifié sur la double-croche (1/4 de temps) suivante de la Beat Grid. Une voix par
//! Lane ; une relance efface l'ancienne voix en fondu. Les voix lisent les Stems du `Mix` : rien
//! n'est alloué sur le thread audio.

use crate::input::buttons;
use crate::mix::{Mix, CHANNELS};
use crate::timeline::Lane;

/// Réglages du sampler.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SamplerConfig {
    /// Quantification sur la double-croche suivante ; sinon, le sample part au début du
    /// buffer qui traite l'appui.
    pub quantize: bool,
    /// Fondu de sortie de l'ancienne voix à une relance, en secondes (0 = coupure nette).
    pub retrigger_fade_s: f32,
}

impl Default for SamplerConfig {
    fn default() -> Self {
        Self {
            quantize: true,
            retrigger_fade_s: 0.005,
        }
    }
}

const LANES: [(Lane, u32); 3] = [
    (Lane::Green, buttons::GREEN),
    (Lane::Blue, buttons::BLUE),
    (Lane::Red, buttons::RED),
];

/// Voix : le sample `n`, lu à la frame `frame`.
#[derive(Debug, Clone, Copy)]
struct Voice {
    sample: u8,
    frame: usize,
}

impl Voice {
    /// Frame suivante de la voix, ou `None` à la fin du sample.
    fn next(&mut self, mix: &Mix) -> Option<[f32; CHANNELS]> {
        let stem = mix.sample(self.sample)?;
        let start = self.frame * CHANNELS;
        let frame = stem.samples().get(start..start + CHANNELS)?;
        self.frame += 1;
        Some([frame[0], frame[1]])
    }
}

#[derive(Debug, Clone, Copy, Default)]
struct LaneVoices {
    /// Bouton de la Lane au dernier état reçu, et appui à traiter au prochain buffer.
    held: bool,
    pressed: bool,
    /// Départ prévu : sample et Song Position.
    pending: Option<(u8, i64)>,
    voice: Option<Voice>,
    /// Ancienne voix en fondu de sortie, et frames de fondu déjà faites.
    fading: Option<(Voice, u32)>,
}

#[derive(Debug, Clone)]
pub(crate) struct Sampler {
    config: SamplerConfig,
    fade_frames: u32,
    lanes: [LaneVoices; 3],
    /// Départs de ce buffer, à publier : sample et Song Position, par Lane.
    started: [Option<(u8, i64)>; 3],
}

impl Sampler {
    pub(crate) fn new(config: SamplerConfig, sample_rate: u32) -> Self {
        Self {
            config,
            fade_frames: (config.retrigger_fade_s.max(0.0) * sample_rate as f32).round() as u32,
            lanes: [LaneVoices::default(); 3],
            started: [None; 3],
        }
    }

    /// Nouvel état des boutons : note les appuis (passage de relâché à appuyé).
    pub(crate) fn on_buttons(&mut self, bits: u32) {
        for (lane, (_, bit)) in self.lanes.iter_mut().zip(LANES) {
            let held = bits & bit != 0;
            if held && !lane.held {
                lane.pressed = true;
            }
            lane.held = held;
        }
    }

    /// Début de buffer, à la Song Position `position` : chaque appui dans une Zone de sample de
    /// sa Lane prévoit un départ, sur la double-croche suivante si la quantification est active
    /// et qu'il y a une Beat Grid. Hors lecture, l'appui est oublié.
    pub(crate) fn update(&mut self, mix: Option<&Mix>, playing: bool, position: i64) {
        for (lane, (name, _)) in self.lanes.iter_mut().zip(LANES) {
            if !std::mem::take(&mut lane.pressed) || !playing {
                continue;
            }
            let Some(mix) = mix else { continue };
            let timeline = mix.timeline();
            let Some(n) = timeline.sample_zone_at(name, position) else {
                continue;
            };
            if mix.sample(n).is_none() {
                continue;
            }
            let quantized = match (
                self.config.quantize,
                timeline.beat_frames_at(position),
                timeline.beat_offset_at(position),
            ) {
                (true, Some(beat), Some(offset)) => {
                    let sixteenth = beat / 4.0;
                    let into = offset.rem_euclid(sixteenth);
                    if into == 0.0 {
                        position
                    } else {
                        position + (sixteenth - into).ceil() as i64
                    }
                }
                _ => position,
            };
            lane.pending = Some((n, quantized));
        }
    }

    /// Coupe les voix et oublie les départs prévus (seek, Rewind, nouveau Mix).
    pub(crate) fn cut(&mut self) {
        for lane in &mut self.lanes {
            lane.pending = None;
            lane.voice = None;
            lane.fading = None;
        }
    }

    /// Frame des voix de la Lane `index` (0 Green, 1 Blue, 2 Red) à la Song Position `position`.
    pub(crate) fn next_frame(&mut self, index: usize, mix: &Mix, position: i64) -> [f32; CHANNELS] {
        let lane = &mut self.lanes[index];
        if let Some((n, start)) = lane.pending {
            if position >= start {
                lane.pending = None;
                if let Some(old) = lane.voice.take() {
                    lane.fading = (self.fade_frames > 0).then_some((old, 0));
                }
                lane.voice = Some(Voice {
                    sample: n,
                    frame: 0,
                });
                self.started[index] = Some((n, position));
            }
        }
        let mut out = [0.0; CHANNELS];
        if let Some(voice) = lane.voice.as_mut() {
            match voice.next(mix) {
                Some(frame) => out = frame,
                None => lane.voice = None,
            }
        }
        if let Some((voice, done)) = lane.fading.as_mut() {
            let gain = (self.fade_frames - *done) as f32 / self.fade_frames as f32;
            match voice.next(mix) {
                Some(frame) => {
                    for (o, s) in out.iter_mut().zip(frame) {
                        *o += s * gain;
                    }
                    *done += 1;
                    if *done == self.fade_frames {
                        lane.fading = None;
                    }
                }
                None => lane.fading = None,
            }
        }
        out
    }

    /// Départs du buffer écoulé, triés par position ; les oublie.
    pub(crate) fn take_started(&mut self) -> [Option<(u8, i64)>; 3] {
        let mut started = std::mem::take(&mut self.started);
        started.sort_by_key(|s| s.map_or(i64::MAX, |(_, p)| p));
        started
    }
}
