//! Implémentations du port `Effect` (engine.md §5) et banque d'effets du moteur.
//!
//! Chaque effet préalloue ses tampons à sa création : `process` n'alloue jamais.

use rro_core::{Effect, EffectBank, EffectContext, EffectKind, EffectSlot, SAMPLE_RATE};

/// Banque d'effets du moteur : un Filter, un BeatRoll et un Delay à chaque emplacement.
pub fn bank() -> EffectBank {
    let mut bank = EffectBank::new();
    for slot in [
        EffectSlot::Green,
        EffectSlot::Blue,
        EffectSlot::Red,
        EffectSlot::All,
    ] {
        bank.set(slot, EffectKind::Filter, Box::new(Filter::new()));
        bank.set(slot, EffectKind::BeatRoll, Box::new(BeatRoll::new()));
        bank.set(slot, EffectKind::Delay, Box::new(Delay::new()));
    }
    bank
}

/// Réglages du Delay (🔬, à régler à l'écoute).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DelayConfig {
    /// Tempo le plus lent prévu : il fixe la taille de la ligne de retard (1/4 de temps à ce
    /// tempo). Plus lent, le retard est borné à cette taille.
    pub min_bpm: f64,
    /// Feedback au paramètre 1 ; il va de 0 (paramètre 0) à cette valeur, en ligne droite.
    pub max_feedback: f32,
    /// Niveau de l'écho ajouté au son d'origine, qui reste à plein niveau.
    pub wet: f32,
}

impl Default for DelayConfig {
    fn default() -> Self {
        Self {
            min_bpm: 60.0,
            max_feedback: 0.9,
            wet: 0.5,
        }
    }
}

/// Delay (engine.md §5) : un écho 1/4 de temps plus tard, synchronisé sur la Beat Grid.
///
/// La ligne de retard boucle sur elle-même : `ligne[n] = x[n] + fb · ligne[n − D]`, et la sortie
/// vaut `x[n] + wet · ligne[n − D]`. Le retard D est lu avec une interpolation linéaire, pour
/// suivre une grille fractionnaire. Sans Beat Grid, le son passe sans modification.
#[derive(Debug, Clone)]
pub struct Delay {
    config: DelayConfig,
    /// Ligne de retard circulaire, préallouée.
    line: Vec<[f32; 2]>,
    write: usize,
}

impl Default for Delay {
    fn default() -> Self {
        Self::new()
    }
}

impl Delay {
    pub fn new() -> Self {
        Self::with_config(DelayConfig::default())
    }

    pub fn with_config(config: DelayConfig) -> Self {
        let quarter = (60.0 / config.min_bpm * f64::from(SAMPLE_RATE) / 4.0).ceil() as usize;
        Self {
            config,
            line: vec![[0.0; 2]; quarter + 2],
            write: 0,
        }
    }

    /// Valeur de la ligne `delay` frames avant la position d'écriture (1 ≤ `delay` ≤ taille − 2).
    fn read(&self, delay: f64) -> [f32; 2] {
        let len = self.line.len();
        let whole = delay.floor() as usize;
        let frac = (delay - whole as f64) as f32;
        let at = |back: usize| self.line[(self.write + len - back) % len];
        let (a, b) = (at(whole), at(whole + 1));
        [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac]
    }
}

impl Effect for Delay {
    fn process(&mut self, frame: [f32; 2], ctx: &EffectContext) -> [f32; 2] {
        let Some(beat) = ctx.beat_frames else {
            return frame;
        };
        let max = (self.line.len() - 2) as f64;
        let delay = (beat / 4.0).clamp(1.0, max);
        let echo = self.read(delay);
        let feedback = self.config.max_feedback * ctx.param.clamp(0.0, 1.0);
        let mut out = frame;
        for c in 0..2 {
            self.line[self.write][c] = frame[c] + feedback * echo[c];
            out[c] = frame[c] + self.config.wet * echo[c];
        }
        self.write = (self.write + 1) % self.line.len();
        out
    }

    fn reset(&mut self) {
        self.line.fill([0.0; 2]);
        self.write = 0;
    }
}

/// Réglages du BeatRoll (🔬, à régler à l'écoute).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BeatRollConfig {
    /// Tempo le plus lent prévu : il fixe la taille du tampon (1/4 de temps à ce tempo). Plus
    /// lent, la boucle est bornée à cette taille.
    pub min_bpm: f64,
    /// Fondu enchaîné à chaque bouclage, en secondes (0 = bouclage net).
    pub fade_s: f64,
}

impl Default for BeatRollConfig {
    fn default() -> Self {
        Self {
            min_bpm: 60.0,
            fade_s: 0.002,
        }
    }
}

/// Fondu enchaîné en cours : la suite naturelle de l'extrait (`continuation`) s'efface pendant
/// que le début de la boucle entre.
#[derive(Debug, Clone, Copy)]
struct LoopFade {
    continuation: usize,
    done: usize,
    total: usize,
}

/// BeatRoll (engine.md §5) : répète un extrait aligné sur la Beat Grid.
///
/// - **Point de départ** : le premier quart de temps de la grille vu après `reset` (ou après un
///   saut de Song Position). Avant lui, le son passe sans modification.
/// - **Capture** : le premier quart de temps à partir de ce point (plus la durée du fondu) est
///   enregistré une fois ; la boucle relit son début, de 1/4, 1/8, 1/16 ou 1/32 de temps selon le
///   paramètre (de 0 à 1). Toutes ces tailles divisent le quart de temps : la boucle reste
///   alignée sur la grille.
/// - **Changement de cran** : il ne prend effet qu'au bouclage suivant.
/// - **Bouclage** : fondu enchaîné entre la suite de l'extrait et le début de la boucle.
/// - **Sans Beat Grid**, le son passe sans modification.
#[derive(Debug, Clone)]
pub struct BeatRoll {
    /// Extrait capturé, préalloué : 1/4 de temps au tempo le plus lent, plus le fondu.
    buffer: Vec<[f32; 2]>,
    recorded: usize,
    /// Frames écoulées depuis le point de départ (fractionnaires : la grille l'est) ; `None` avant
    /// le point de départ.
    elapsed: Option<f64>,
    /// Position de lecture dans la boucle, et taille de la boucle, en frames.
    phase: f64,
    length: f64,
    fade: Option<LoopFade>,
    fade_frames: usize,
    last_position: Option<i64>,
}

impl Default for BeatRoll {
    fn default() -> Self {
        Self::new()
    }
}

impl BeatRoll {
    pub fn new() -> Self {
        Self::with_config(BeatRollConfig::default())
    }

    pub fn with_config(config: BeatRollConfig) -> Self {
        let rate = f64::from(SAMPLE_RATE);
        let quarter = (60.0 / config.min_bpm * rate / 4.0).ceil() as usize;
        let fade_frames = (config.fade_s * rate).round() as usize;
        Self {
            buffer: vec![[0.0; 2]; quarter + fade_frames + 1],
            recorded: 0,
            elapsed: None,
            phase: 0.0,
            length: 0.0,
            fade: None,
            fade_frames,
            last_position: None,
        }
    }

    /// Plus longue boucle que le tampon permet, fondu compris.
    fn max_length(&self) -> f64 {
        (self.buffer.len() - self.fade_frames - 1) as f64
    }

    /// Taille de la boucle pour `param`, en frames : 1/4, 1/8, 1/16 ou 1/32 de temps.
    fn target_length(&self, param: f32, beat: f64) -> f64 {
        let division = match param {
            p if p < 0.25 => 4.0,
            p if p < 0.5 => 8.0,
            p if p < 0.75 => 16.0,
            _ => 32.0,
        };
        (beat / division).min(self.max_length())
    }

    /// Oublie la boucle : le prochain quart de temps sera un nouveau point de départ.
    fn restart(&mut self) {
        self.recorded = 0;
        self.elapsed = None;
        self.fade = None;
    }
}

impl Effect for BeatRoll {
    fn process(&mut self, frame: [f32; 2], ctx: &EffectContext) -> [f32; 2] {
        let (Some(beat), Some(offset)) = (ctx.beat_frames, ctx.beat_offset) else {
            self.restart();
            self.last_position = None;
            return frame;
        };
        if self
            .last_position
            .is_some_and(|p| p + 1 != ctx.song_position)
        {
            self.restart();
        }
        self.last_position = Some(ctx.song_position);

        let elapsed = match self.elapsed {
            Some(e) => e,
            None => {
                // Point de départ : la première frame qui suit un quart de temps de la grille.
                let quarter = beat / 4.0;
                let into_quarter = offset.rem_euclid(quarter);
                if into_quarter >= 1.0 {
                    return frame;
                }
                self.phase = into_quarter;
                self.length = self.target_length(ctx.param, beat);
                into_quarter
            }
        };
        if self.recorded < self.buffer.len() {
            self.buffer[self.recorded] = frame;
            self.recorded += 1;
        }
        if self.phase >= self.length {
            // Bouclage : le cran du dial s'applique ici, aligné sur le point de départ.
            let continuation = self.phase as usize;
            self.length = self.target_length(ctx.param, beat);
            self.phase = elapsed.rem_euclid(self.length);
            let total = self.fade_frames.min((self.length / 2.0) as usize);
            self.fade = (total > 0).then_some(LoopFade {
                continuation,
                done: 0,
                total,
            });
        }
        let last = self.recorded - 1;
        let mut out = self.buffer[(self.phase as usize).min(last)];
        if let Some(fade) = self.fade.as_mut() {
            let w = (fade.total - fade.done) as f32 / fade.total as f32;
            let tail = self.buffer[(fade.continuation + fade.done).min(last)];
            for (o, t) in out.iter_mut().zip(tail) {
                *o = *o * (1.0 - w) + t * w;
            }
            fade.done += 1;
            if fade.done == fade.total {
                self.fade = None;
            }
        }
        self.phase += 1.0;
        self.elapsed = Some(elapsed + 1.0);
        out
    }

    fn reset(&mut self) {
        self.restart();
        self.last_position = None;
    }
}

/// Biquad du second ordre, forme directe I, un état par canal.
#[derive(Debug, Clone, Copy, Default)]
struct Biquad {
    b: [f64; 3],
    a: [f64; 2],
    x: [[f64; 2]; 2],
    y: [[f64; 2]; 2],
}

impl Biquad {
    /// Coefficients d'un passe-bas (`high_pass` faux) ou d'un passe-haut à `cutoff` Hz, facteur de
    /// qualité `q` (formules classiques de l'« Audio EQ Cookbook »).
    fn set(&mut self, high_pass: bool, cutoff: f64, q: f64) {
        let w0 = std::f64::consts::TAU * cutoff / f64::from(SAMPLE_RATE);
        let (sin, cos) = w0.sin_cos();
        let alpha = sin / (2.0 * q);
        let a0 = 1.0 + alpha;
        let (b0, b1) = if high_pass {
            ((1.0 + cos) / 2.0, -(1.0 + cos))
        } else {
            ((1.0 - cos) / 2.0, 1.0 - cos)
        };
        self.b = [b0 / a0, b1 / a0, b0 / a0];
        self.a = [-2.0 * cos / a0, (1.0 - alpha) / a0];
    }

    fn clear(&mut self) {
        self.x = [[0.0; 2]; 2];
        self.y = [[0.0; 2]; 2];
    }

    fn process(&mut self, frame: [f32; 2]) -> [f32; 2] {
        let mut out = [0.0f32; 2];
        for c in 0..2 {
            let x0 = f64::from(frame[c]);
            let [x1, x2] = self.x[c];
            let [y1, y2] = self.y[c];
            let y0 =
                self.b[0] * x0 + self.b[1] * x1 + self.b[2] * x2 - self.a[0] * y1 - self.a[1] * y2;
            self.x[c] = [x0, x1];
            self.y[c] = [y0, y1];
            out[c] = y0 as f32;
        }
        out
    }
}

/// Réglages du Filter (🔬, à régler à l'écoute).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FilterConfig {
    /// Coupure du passe-bas à 0 et à 0,5 du paramètre, en Hz (échelle logarithmique).
    pub low_pass_min_hz: f64,
    pub low_pass_max_hz: f64,
    /// Coupure du passe-haut à 0,5 et à 1 du paramètre, en Hz (échelle logarithmique).
    pub high_pass_min_hz: f64,
    pub high_pass_max_hz: f64,
    pub q: f64,
    /// Lissage du paramètre, en secondes.
    pub smoothing_s: f64,
    /// Demi-largeur, autour de 0,5, du mélange progressif entre le son d'origine et le filtre.
    pub blend_half_width: f64,
}

impl Default for FilterConfig {
    fn default() -> Self {
        Self {
            low_pass_min_hz: 200.0,
            low_pass_max_hz: 20_000.0,
            high_pass_min_hz: 20.0,
            high_pass_max_hz: 5_000.0,
            q: std::f64::consts::FRAC_1_SQRT_2,
            smoothing_s: 0.010,
            blend_half_width: 0.05,
        }
    }
}

/// Filter (engine.md §5) : passe-bas de 0 à 0,5 du paramètre, rien à 0,5, passe-haut de 0,5 à 1.
/// Les deux filtres tournent en permanence, états à jour. Près de 0,5, ils sont presque
/// transparents en niveau mais pas en phase : passer net de l'un à l'autre ferait sauter le
/// signal. Autour de 0,5 (± `blend_half_width`), la sortie mélange donc progressivement le son
/// d'origine (seul à 0,5) et le filtre du côté visé (seul au bord) : elle varie continûment avec
/// le paramètre.
#[derive(Debug, Clone)]
pub struct Filter {
    config: FilterConfig,
    low_pass: Biquad,
    high_pass: Biquad,
    /// Paramètre lissé ; `None` après `reset`, calé sur le premier paramètre reçu.
    smoothed: Option<f64>,
    /// Paramètre lissé pour lequel les coefficients ont été calculés.
    computed_for: Option<f64>,
    smoothing_k: f64,
}

impl Default for Filter {
    fn default() -> Self {
        Self::new()
    }
}

impl Filter {
    pub fn new() -> Self {
        Self::with_config(FilterConfig::default())
    }

    pub fn with_config(config: FilterConfig) -> Self {
        let frames = config.smoothing_s * f64::from(SAMPLE_RATE);
        Self {
            config,
            low_pass: Biquad::default(),
            high_pass: Biquad::default(),
            smoothed: None,
            computed_for: None,
            smoothing_k: if frames > 0.0 {
                1.0 - (-1.0 / frames).exp()
            } else {
                1.0
            },
        }
    }

    fn update_coefficients(&mut self, p: f64) {
        if self.computed_for == Some(p) {
            return;
        }
        let c = self.config;
        let log_lerp = |a: f64, b: f64, t: f64| a * (b / a).powf(t.clamp(0.0, 1.0));
        // Sous 0,5 : passe-bas actif, passe-haut au repos à son minimum ; au-dessus, l'inverse.
        let low = if p < 0.5 {
            log_lerp(c.low_pass_min_hz, c.low_pass_max_hz, p / 0.5)
        } else {
            c.low_pass_max_hz
        };
        let high = if p > 0.5 {
            log_lerp(c.high_pass_min_hz, c.high_pass_max_hz, (p - 0.5) / 0.5)
        } else {
            c.high_pass_min_hz
        };
        // Coupure bornée sous Nyquist, pour un passe-bas à 20 kHz stable.
        let nyquist = f64::from(SAMPLE_RATE) / 2.0 * 0.95;
        self.low_pass.set(false, low.min(nyquist), c.q);
        self.high_pass.set(true, high.min(nyquist), c.q);
        self.computed_for = Some(p);
    }
}

impl Effect for Filter {
    fn process(&mut self, frame: [f32; 2], ctx: &EffectContext) -> [f32; 2] {
        let target = f64::from(ctx.param);
        let p = match self.smoothed {
            None => target,
            Some(s) => s + self.smoothing_k * (target - s),
        };
        self.smoothed = Some(p);
        self.update_coefficients(p);
        let low = self.low_pass.process(frame);
        let high = self.high_pass.process(frame);
        let filtered = if p < 0.5 { low } else { high };
        let d = (p - 0.5).abs();
        let half = self.config.blend_half_width;
        if d >= half {
            return filtered;
        }
        if d == 0.0 {
            return frame;
        }
        let w = (d / half) as f32;
        [
            filtered[0] * w + frame[0] * (1.0 - w),
            filtered[1] * w + frame[1] * (1.0 - w),
        ]
    }

    fn reset(&mut self) {
        self.low_pass.clear();
        self.high_pass.clear();
        self.smoothed = None;
    }
}
