//! Timeline : contenu d'un Chart une fois chargé : Zones, Markers de tempo et de Section,
//! Notes de crossfade (M4 : Scratch Zones ; M5a : le reste). Les positions sont en frames à 48 kHz ;
//! la validation du Chart est faite par l'adapter. Tout est construit au chargement : rien n'est
//! alloué sur le thread audio.

use std::ops::Range;

/// Couleur qui adresse Notes, Zones, boutons et Stems.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Lane {
    Green,
    Blue,
    Red,
}

/// Effet d'une Zone d'effets (engine.md §5). Les autres effets viendront après M5b.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum EffectKind {
    Filter,
    BeatRoll,
    Delay,
}

/// Type d'une Zone.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ZoneKind {
    Scratch,
    /// Forced Center Zone (note 23) : le Crossfader y est forcé au centre.
    ForcedCentre,
    /// Euphoria Phrase (note 15) : signalée à l'application, qui gère la jauge.
    Euphoria,
    /// Zone d'effets (notes 12 à 14) ; `all` (note 22) : l'effet traite tout le mix, et la Zone
    /// porte la Lane Red par convention.
    Effect {
        effect: EffectKind,
        all: bool,
    },
    /// Zone de sample freestyle (note 16) : le bouton de la Lane déclenche le sample `n` (1 à 99).
    Sample(u8),
    /// Freestyle Crossfade Zone (note 17), sur la Lane Red : le joueur y mixe librement au
    /// Crossfader. Le moteur la signale sans changer l'audio.
    FreestyleCrossfade,
}

/// Marker de tempo : à partir de `start`, un temps tous les `beat_frames` (fractionnaire, pour
/// que la Beat Grid ne dérive pas), jusqu'au Marker de tempo suivant.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TempoMarker {
    pub start: i64,
    pub beat_frames: f64,
}

/// Marker de Section : `start` est son Checkpoint.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Section {
    pub start: i64,
    pub name: String,
}

/// Cible d'une Note de crossfade (notes 9, 10, 11).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CrossfadeTarget {
    Green,
    Centre,
    Blue,
}

impl CrossfadeTarget {
    /// Position du Crossfader visée : −1 (Green), 0 (centre), +1 (Blue).
    pub fn position(self) -> f32 {
        match self {
            CrossfadeTarget::Green => -1.0,
            CrossfadeTarget::Centre => 0.0,
            CrossfadeTarget::Blue => 1.0,
        }
    }
}

/// Note de crossfade : à partir de `start`, la cible du Chart est `target`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CrossfadeNote {
    pub start: i64,
    pub target: CrossfadeTarget,
}

/// Direction attendue d'une Note de scratch (notes 3 à 8).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ScratchDirection {
    Up,
    Down,
    /// Toutes directions (notes 7, 8).
    Any,
}

/// Type d'une Note de jeu (PRD M7a) : le moteur la transmet, le Judge la juge.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlayNoteKind {
    /// Tap (notes 0, 1, 2).
    Tap(Lane),
    /// Scratch (notes 3 à 8), sur la Lane Green ou Blue.
    Scratch {
        lane: Lane,
        direction: ScratchDirection,
    },
    /// Spike de crossfade (notes 27, 28, 29).
    Spike(CrossfadeTarget),
    /// Repère freestyle (notes 31, 32) : un côté, Green ou Blue, où passer le Crossfader dans une
    /// Freestyle Crossfade Zone ; il ne sert qu'au score.
    FreestyleCue(CrossfadeTarget),
}

/// Note de jeu, en frames ; `end` n'existe que pour une Note tenue.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlayNote {
    pub kind: PlayNoteKind,
    pub start: i64,
    pub end: Option<i64>,
}

/// Intervalle `[start, end)` de la Timeline, en frames, avec un type et une Lane.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Zone {
    pub kind: ZoneKind,
    pub lane: Lane,
    pub start: i64,
    pub end: i64,
}

impl Zone {
    /// Vrai si `position` est dans `[start, end)`.
    pub fn contains(&self, position: i64) -> bool {
        self.start <= position && position < self.end
    }
}

/// Notes, Zones et Markers d'un Chart chargé ; vide pour un Mix sans Chart.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Timeline {
    zones: Vec<Zone>,
    tempo_markers: Vec<TempoMarker>,
    sections: Vec<Section>,
    crossfade_notes: Vec<CrossfadeNote>,
    play_notes: Vec<PlayNote>,
}

impl Timeline {
    pub fn new(zones: Vec<Zone>) -> Self {
        Self {
            zones,
            ..Self::default()
        }
    }

    /// Ajoute les Markers de tempo, triés par position.
    pub fn with_tempo_markers(mut self, mut markers: Vec<TempoMarker>) -> Self {
        markers.sort_by_key(|m| m.start);
        self.tempo_markers = markers;
        self
    }

    /// Ajoute les Markers de Section, triés par position.
    pub fn with_sections(mut self, mut sections: Vec<Section>) -> Self {
        sections.sort_by_key(|s| s.start);
        self.sections = sections;
        self
    }

    /// Ajoute les Notes de crossfade, triées par position.
    pub fn with_crossfade_notes(mut self, mut notes: Vec<CrossfadeNote>) -> Self {
        notes.sort_by_key(|n| n.start);
        self.crossfade_notes = notes;
        self
    }

    /// Ajoute les Notes de jeu, triées par position (tri stable : l'ordre du Chart départage).
    pub fn with_play_notes(mut self, mut notes: Vec<PlayNote>) -> Self {
        notes.sort_by_key(|n| n.start);
        self.play_notes = notes;
        self
    }

    /// Les Notes de jeu, triées par position : le moteur ne s'en sert pas, il les transmet.
    pub fn play_notes(&self) -> &[PlayNote] {
        &self.play_notes
    }

    pub fn zones(&self) -> &[Zone] {
        &self.zones
    }

    pub fn tempo_markers(&self) -> &[TempoMarker] {
        &self.tempo_markers
    }

    pub fn sections(&self) -> &[Section] {
        &self.sections
    }

    pub fn crossfade_notes(&self) -> &[CrossfadeNote] {
        &self.crossfade_notes
    }

    /// Cible de crossfade du Chart à `position` : celle de la dernière Note de crossfade placée à
    /// `position` ou avant ; le centre (0) avant la première Note, ou sans Note.
    pub fn crossfade_target_at(&self, position: i64) -> f32 {
        let after = self
            .crossfade_notes
            .partition_point(|n| n.start <= position);
        after
            .checked_sub(1)
            .map_or(0.0, |i| self.crossfade_notes[i].target.position())
    }

    /// Checkpoint du Rewind depuis `position` (engine.md §4) : le début de la Section en cours, ou
    /// celui de la précédente si l'on est à moins de `previous_within` frames du début de la Section
    /// en cours (et qu'il y en a une). Avant la première Section, ou sans Section : le début du Mix
    /// (0), sans index. Renvoie la position et l'index de la Section.
    pub fn rewind_checkpoint(&self, position: i64, previous_within: i64) -> (i64, Option<u32>) {
        let after = self.sections.partition_point(|s| s.start <= position);
        let Some(current) = after.checked_sub(1) else {
            return (0, None);
        };
        let index = if position - self.sections[current].start < previous_within && current > 0 {
            current - 1
        } else {
            current
        };
        (self.sections[index].start, Some(index as u32))
    }

    /// Durée d'un temps à `position`, en frames : celle du Marker de tempo en cours (le premier
    /// avant lui) ; `None` sans Marker de tempo.
    pub fn beat_frames_at(&self, position: i64) -> Option<f64> {
        let after = self.tempo_markers.partition_point(|m| m.start <= position);
        self.tempo_markers
            .get(after.saturating_sub(1))
            .map(|m| m.beat_frames)
    }

    /// Frames écoulées depuis le dernier temps de la Beat Grid à `position`, dans
    /// [0 ; `beat_frames`[. Le premier Marker de tempo se prolonge vers l'arrière ; `None`
    /// sans Marker de tempo.
    pub fn beat_offset_at(&self, position: i64) -> Option<f64> {
        let after = self.tempo_markers.partition_point(|m| m.start <= position);
        let m = self.tempo_markers.get(after.saturating_sub(1))?;
        (m.beat_frames > 0.0).then(|| ((position - m.start) as f64).rem_euclid(m.beat_frames))
    }

    /// Vrai si `position` est dans une Zone de type `kind`, quelle que soit sa Lane.
    pub fn in_zone(&self, kind: ZoneKind, position: i64) -> bool {
        self.zones
            .iter()
            .any(|z| z.kind == kind && z.contains(position))
    }

    /// Temps de la Beat Grid dans `range`, en frames arrondies, dans l'ordre. Chaque
    /// Marker de tempo règne de sa position au suivant ; le premier se prolonge aussi vers
    /// l'arrière (Pré-roll). Calculé à la volée depuis la position exacte : pas de dérive,
    /// pas d'allocation. Sans Marker de tempo, aucun temps.
    pub fn beats_in(&self, range: Range<i64>) -> impl Iterator<Item = i64> + '_ {
        let markers = &self.tempo_markers;
        markers.iter().enumerate().flat_map(move |(i, m)| {
            let seg_start = if i == 0 { i64::MIN } else { m.start };
            let seg_end = markers.get(i + 1).map_or(i64::MAX, |n| n.start);
            let lo = range.start.max(seg_start);
            let hi = range.end.min(seg_end);
            let beat = m.beat_frames;
            let valide = beat > 0.0 && lo < hi;
            // Un temps avant le premier candidat, pour que l'arrondi ne fasse rien manquer.
            let premier = if valide {
                ((lo - m.start) as f64 / beat).floor() as i64 - 1
            } else {
                0
            };
            (premier..)
                .map(move |k| (m.start as f64 + k as f64 * beat).round() as i64)
                .take_while(move |&p| valide && p < hi)
                .filter(move |&p| p >= lo)
        })
    }

    /// Vrai si la Song Position `position` est dans une Scratch Zone de `lane`.
    /// Sample visé par la Zone de sample de `lane` qui couvre `position`, s'il y en a une.
    pub fn sample_zone_at(&self, lane: Lane, position: i64) -> Option<u8> {
        self.zones.iter().find_map(|z| match z.kind {
            ZoneKind::Sample(n) if z.lane == lane && z.contains(position) => Some(n),
            _ => None,
        })
    }

    pub fn in_scratch_zone(&self, lane: Lane, position: i64) -> bool {
        self.zones
            .iter()
            .any(|z| z.kind == ZoneKind::Scratch && z.lane == lane && z.contains(position))
    }
}

/// Niveau de jeu : un Mix a un Chart par Difficulté.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Difficulty {
    Beginner,
    Easy,
    Medium,
    Hard,
    Expert,
}

impl Difficulty {
    pub const ALL: [Difficulty; 5] = [
        Difficulty::Beginner,
        Difficulty::Easy,
        Difficulty::Medium,
        Difficulty::Hard,
        Difficulty::Expert,
    ];

    /// Nom en minuscules, tel qu'il apparaît dans `chart_<nom>.json` et en ligne de commande.
    pub fn name(self) -> &'static str {
        match self {
            Difficulty::Beginner => "beginner",
            Difficulty::Easy => "easy",
            Difficulty::Medium => "medium",
            Difficulty::Hard => "hard",
            Difficulty::Expert => "expert",
        }
    }

    /// Réciproque de [`Difficulty::name`].
    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|d| d.name() == name)
    }
}
