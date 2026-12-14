//! Port `Effect` (engine.md §1 et §5) : un effet audio paramétré par le dial. Le trait est ici ;
//! les implémentations vivent dans `rro-adapters`. La banque est construite hors du thread audio,
//! tampons préalloués, puis remise au moteur par `channel_with_effects`.

use crate::timeline::EffectKind;

/// Ce qu'un effet sait de l'instant qu'il traite.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EffectContext {
    /// Paramètre du dial d'effets, dans [0 ; 1].
    pub param: f32,
    /// Durée d'un temps de la Beat Grid, en frames ; `None` sans Beat Grid.
    pub beat_frames: Option<f64>,
    /// Frames écoulées depuis le dernier temps de la Beat Grid, dans [0 ; `beat_frames`[ ;
    /// `None` sans Beat Grid. Sert à aligner les effets sur la grille.
    pub beat_offset: Option<f64>,
    /// Song Position de la frame traitée.
    pub song_position: i64,
}

/// Effet audio, appelé sur le thread audio : ni allocation, ni verrou, ni appel bloquant.
pub trait Effect: Send {
    /// Traite une frame stéréo.
    fn process(&mut self, frame: [f32; 2], ctx: &EffectContext) -> [f32; 2];
    /// Oublie l'état accumulé (ligne de retard, boucle…) : appelé à chaque entrée de Zone.
    fn reset(&mut self);
}

/// Emplacement d'un effet : une Lane, ou tout le mix (`All`, note 22).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum EffectSlot {
    Green,
    Blue,
    Red,
    All,
}

impl EffectSlot {
    pub(crate) const ALL: [EffectSlot; 4] = [Self::Green, Self::Blue, Self::Red, Self::All];

    pub(crate) fn index(self) -> usize {
        match self {
            Self::Green => 0,
            Self::Blue => 1,
            Self::Red => 2,
            Self::All => 3,
        }
    }
}

fn kind_index(kind: EffectKind) -> usize {
    match kind {
        EffectKind::Filter => 0,
        EffectKind::BeatRoll => 1,
        EffectKind::Delay => 2,
    }
}

/// Banque d'effets : au plus une instance par emplacement et par effet. Une place vide laisse
/// passer le son sans le modifier.
#[derive(Default)]
pub struct EffectBank {
    effects: [[Option<Box<dyn Effect>>; 3]; 4],
}

impl std::fmt::Debug for EffectBank {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let filled = self
            .effects
            .iter()
            .flatten()
            .filter(|e| e.is_some())
            .count();
        write!(f, "EffectBank({filled} effets)")
    }
}

impl EffectBank {
    pub fn new() -> Self {
        Self::default()
    }

    /// Place `effect` à l'emplacement `slot`, pour les Zones de l'effet `kind`.
    pub fn set(&mut self, slot: EffectSlot, kind: EffectKind, effect: Box<dyn Effect>) {
        self.effects[slot.index()][kind_index(kind)] = Some(effect);
    }

    /// Vrai si un effet est placé à `slot` pour `kind`.
    pub fn contains(&self, slot: EffectSlot, kind: EffectKind) -> bool {
        self.effects[slot.index()][kind_index(kind)].is_some()
    }

    pub(crate) fn get_mut(
        &mut self,
        slot: EffectSlot,
        kind: EffectKind,
    ) -> Option<&mut (dyn Effect + 'static)> {
        self.effects[slot.index()][kind_index(kind)].as_deref_mut()
    }
}

/// Réglages communs aux effets.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EffectsConfig {
    /// Fondu entre le son traité et le son d'origine, à l'entrée et à la sortie d'une Zone
    /// d'effets, en secondes (0 = bascule nette).
    pub fade_s: f32,
}

impl Default for EffectsConfig {
    fn default() -> Self {
        Self { fade_s: 0.005 }
    }
}

/// État d'un emplacement : l'effet en cours (et la Zone qui l'a activé), et son poids dans le
/// mélange (0 = son d'origine, 1 = son traité).
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub(crate) struct SlotState {
    /// Une Zone d'effets couvre la Song Position (au début du buffer).
    pub(crate) active: bool,
    pub(crate) current: Option<EffectKind>,
    /// Début de la Zone active, pour détecter une nouvelle entrée ; `None` hors Zone.
    pub(crate) zone_start: Option<i64>,
    pub(crate) weight: f32,
}
