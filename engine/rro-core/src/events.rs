//! Engine Events (engine.md §8) : faits publiés par le moteur vers l'application, par une file sans
//! verrou du thread audio vers le contrôle. Taille fixe : aucune allocation pour les publier.

use crate::crossfader::CrossfaderZone;
use crate::timeline::{Lane, ZoneKind};

/// Sens de la platine publié au Judge (`ScratchMotion`), avec seuil et hystérésis
/// (`GestureConfig`) : `Up` en sens horaire (gardé après le test sur platine, #140), `Down` en sens
/// inverse, `Still` quand elle revient sous le seuil.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlatterMotion {
    Up,
    Down,
    Still,
}

/// Nature d'un Engine Event.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineEventKind {
    /// Un temps de la Beat Grid.
    Beat,
    /// Début de la Section d'index donné (dans `Timeline::sections`).
    SectionStart(u32),
    /// Entrée dans une Zone.
    ZoneEnter { kind: ZoneKind, lane: Lane },
    /// Sortie d'une Zone (à sa position de fin).
    ZoneExit { kind: ZoneKind, lane: Lane },
    /// Fin des Stems atteinte.
    MixEnded,
    /// La platine a tourné en arrière assez vite et assez longtemps : l'application
    /// décide du Rewind selon la jauge (ADR 0008).
    RewindGesture,
    /// Le bouton Euphoria a été appuyé (`true`) ou relâché (`false`).
    EuphoriaButton(bool),
    /// Fin du Rewind : la Song Position a sauté au Checkpoint de la Section d'index donné, ou au
    /// début du Mix (`None`) s'il n'y a pas de Section avant.
    RewindDone(Option<u32>),
    /// Un sample freestyle démarre (numéro du sample), à la position où le son démarre.
    SampleTriggered(u8),
    /// Le bouton d'une Lane vient d'être appuyé (PRD M7a).
    ButtonDown(Lane),
    /// Le bouton d'une Lane vient d'être relâché.
    ButtonUp(Lane),
    /// La zone du Crossfader du joueur (sans les Overrides) vient de changer.
    CrossfaderZone(CrossfaderZone),
    /// Le sens de la platine vient de changer.
    ScratchMotion(PlatterMotion),
}

/// Engine Event : sa nature et sa position sur la Timeline, en frames de Song Position.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EngineEvent {
    pub kind: EngineEventKind,
    pub position: i64,
}
