//! Crossfader « cut DJ » (engine.md §3.2, ADR 0004) : répartit le gain entre le Deck Green (−1)
//! et le Deck Blue (+1). Le Stem Red n'en dépend pas (ADR 0005).

/// Courbe « cut » : les deux Decks à 0 dB sur presque toute la course ; près d'une extrémité,
/// le gain du Deck opposé descend en rampe linéaire de largeur `ramp`, puis vaut exactement 0
/// dans la zone morte de largeur `dead_zone`. Valeurs provisoires, à mesurer en jeu.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CrossfaderCurve {
    /// Largeur de la zone morte à chaque extrémité, en unités de fader.
    pub dead_zone: f32,
    /// Largeur de la rampe entre le plein gain et la zone morte, en unités de fader.
    pub ramp: f32,
}

impl Default for CrossfaderCurve {
    fn default() -> Self {
        Self {
            dead_zone: 0.05,
            ramp: 0.10,
        }
    }
}

impl CrossfaderCurve {
    /// Gains `(green, blue)` pour la position `x` ∈ [−1 ; +1].
    pub fn gains(&self, x: f32) -> (f32, f32) {
        // Distance à l'extrémité opposée au Deck concerné.
        let blue = self.gain_from_edge(x + 1.0);
        let green = self.gain_from_edge(1.0 - x);
        (green, blue)
    }

    /// Gain d'un Deck dont l'extrémité « coupante » est à `distance` de la position.
    fn gain_from_edge(&self, distance: f32) -> f32 {
        if distance <= self.dead_zone {
            0.0
        } else if distance >= self.dead_zone + self.ramp {
            1.0
        } else {
            (distance - self.dead_zone) / self.ramp
        }
    }
}

/// Source d'un Override du Crossfader, par priorité décroissante (engine.md §3.2).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OverrideSource {
    Rewind,
    Euphoria,
    /// Centre forcé (note 23 du Chart).
    Centre,
}

impl OverrideSource {
    /// Toutes les sources, de la plus prioritaire à la moins prioritaire.
    pub const BY_PRIORITY: [OverrideSource; 3] = [Self::Rewind, Self::Euphoria, Self::Centre];

    fn index(self) -> usize {
        match self {
            Self::Rewind => 0,
            Self::Euphoria => 1,
            Self::Centre => 2,
        }
    }
}

/// Position discrète du Crossfader, exposée au Judge (engine.md §3.2).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CrossfaderZone {
    Green,
    Centre,
    Blue,
}

/// Zone discrète de la position `x`, partant de `zone`, avec hystérésis autour des seuils ±`threshold`.
pub(crate) fn next_zone(
    zone: CrossfaderZone,
    x: f32,
    threshold: f32,
    hysteresis: f32,
) -> CrossfaderZone {
    let enter = threshold + hysteresis;
    let leave = threshold - hysteresis;
    let zone = match zone {
        CrossfaderZone::Centre if x < -enter => CrossfaderZone::Green,
        CrossfaderZone::Centre if x > enter => CrossfaderZone::Blue,
        CrossfaderZone::Green if x > -leave => CrossfaderZone::Centre,
        CrossfaderZone::Blue if x < leave => CrossfaderZone::Centre,
        zone => zone,
    };
    // D'une extrémité à l'autre sans passer par le centre (saut du fader).
    match zone {
        CrossfaderZone::Centre if x < -enter => CrossfaderZone::Green,
        CrossfaderZone::Centre if x > enter => CrossfaderZone::Blue,
        zone => zone,
    }
}

/// Réglages du Crossfader dans `RendererConfig`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CrossfaderConfig {
    pub curve: CrossfaderCurve,
    /// Constante de temps du lissage des gains, en secondes (anti-clic, NF-3).
    pub gain_smoothing_s: f32,
    /// Constante de temps du lissage de position quand un Override fixe la position, en secondes.
    pub override_smoothing_s: f32,
    /// Seuil de la position discrète : Green sous −seuil, Blue au-dessus de +seuil.
    /// Valeur provisoire, à mesurer en jeu.
    pub zone_threshold: f32,
    /// Hystérésis autour du seuil : on entre dans une zone extrême au-delà de seuil + hystérésis
    /// et on en sort en deçà de seuil − hystérésis. Valeur provisoire.
    pub zone_hysteresis: f32,
}

impl Default for CrossfaderConfig {
    fn default() -> Self {
        Self {
            curve: CrossfaderCurve::default(),
            gain_smoothing_s: 0.003,
            override_smoothing_s: 0.020,
            zone_threshold: 0.5,
            zone_hysteresis: 0.05,
        }
    }
}

/// Une transition de position se termine à moins de cet écart de sa cible.
const TRANSITION_EPSILON: f32 = 1e-4;

/// Coefficient d'un filtre du premier ordre par frame, de constante `seconds`.
fn coefficient(seconds: f32, sample_rate: u32) -> f32 {
    let frames = seconds * sample_rate as f32;
    if frames > 0.0 {
        1.0 - (-1.0 / frames).exp()
    } else {
        1.0
    }
}

/// État du Crossfader sur le thread audio : position du joueur, Overrides, position effective
/// et gains lissés.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Crossfader {
    curve: CrossfaderCurve,
    gain_coefficient: f32,
    position_coefficient: f32,
    player: f32,
    /// Cible de chaque source, indexée par `OverrideSource::index`.
    overrides: [Option<f32>; 3],
    /// Position effective : celle du joueur ou de l'Override gagnant, lissée en transition.
    position: f32,
    /// Vrai tant que la position rejoint une cible fixée ou quittée par un Override.
    transitioning: bool,
    target_gains: (f32, f32),
    gains: (f32, f32),
    zone_threshold: f32,
    zone_hysteresis: f32,
    zone: CrossfaderZone,
}

impl Crossfader {
    pub(crate) fn new(config: CrossfaderConfig, sample_rate: u32) -> Self {
        // Au centre : les deux Decks à 0 dB, comme en M1.
        let gains = config.curve.gains(0.0);
        Self {
            curve: config.curve,
            gain_coefficient: coefficient(config.gain_smoothing_s, sample_rate),
            position_coefficient: coefficient(config.override_smoothing_s, sample_rate),
            player: 0.0,
            overrides: [None; 3],
            position: 0.0,
            transitioning: false,
            target_gains: gains,
            gains,
            zone_threshold: config.zone_threshold,
            zone_hysteresis: config.zone_hysteresis,
            zone: CrossfaderZone::Centre,
        }
    }

    /// Position effective : celle du joueur ou de l'Override gagnant, lissée en transition.
    pub(crate) fn position(&self) -> f32 {
        self.position
    }

    /// Position discrète, avec hystérésis.
    pub(crate) fn zone(&self) -> CrossfaderZone {
        self.zone
    }

    /// Met à jour la zone à partir de la position effective (hystérésis autour des seuils).
    fn update_zone(&mut self) {
        self.zone = next_zone(
            self.zone,
            self.position,
            self.zone_threshold,
            self.zone_hysteresis,
        );
    }

    /// Source active la plus prioritaire.
    pub(crate) fn winner(&self) -> Option<OverrideSource> {
        OverrideSource::BY_PRIORITY
            .into_iter()
            .find(|s| self.overrides[s.index()].is_some())
    }

    /// Cible de la position effective : l'Override gagnant, sinon le joueur.
    fn target(&self) -> f32 {
        self.winner()
            .and_then(|s| self.overrides[s.index()])
            .unwrap_or(self.player)
    }

    /// Position du joueur, bornée à [−1 ; +1] ; une valeur non finie est ignorée.
    pub(crate) fn set_position(&mut self, x: f32) {
        if !x.is_finite() {
            return;
        }
        self.player = x.clamp(-1.0, 1.0);
        // Sans Override ni transition, la position du joueur s'applique tout de suite ; en
        // transition vers le joueur, elle est suivie en continu par `next_gains`.
        if self.winner().is_none() && !self.transitioning {
            self.position = self.player;
            self.target_gains = self.curve.gains(self.position);
            // La zone suit la position effective dès qu'elle change, sans attendre une frame.
            self.update_zone();
        }
    }

    /// Active (`Some`) ou libère (`None`) une source ; une cible non finie est ignorée.
    pub(crate) fn set_override(&mut self, source: OverrideSource, target: Option<f32>) {
        let target = match target {
            Some(t) if !t.is_finite() => return,
            Some(t) => Some(t.clamp(-1.0, 1.0)),
            None => None,
        };
        let involved = self.winner().is_some();
        self.overrides[source.index()] = target;
        // Toute position fixée, changée ou quittée par un Override est rejointe en douceur.
        if involved || self.winner().is_some() {
            self.transitioning = true;
        }
    }

    /// Avance les lissages d'une frame et renvoie les gains `(green, blue)` de cette frame.
    pub(crate) fn next_gains(&mut self) -> (f32, f32) {
        if self.transitioning {
            let target = self.target();
            self.position += self.position_coefficient * (target - self.position);
            if (target - self.position).abs() < TRANSITION_EPSILON {
                self.position = target;
                self.transitioning = false;
            }
            self.target_gains = self.curve.gains(self.position);
        }
        self.update_zone();
        let a = self.gain_coefficient;
        self.gains.0 += a * (self.target_gains.0 - self.gains.0);
        self.gains.1 += a * (self.target_gains.1 - self.gains.1);
        self.gains
    }
}
