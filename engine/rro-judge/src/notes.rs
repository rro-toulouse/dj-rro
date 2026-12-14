//! Les Notes que juge le Judge : crossfades et Notes de jeu de la Timeline, en une seule liste
//! triée, dont les index sont ceux des `JudgeResult` (le `GameChart` du C#).

use rro_core::{CrossfadeTarget, Lane, PlayNoteKind, ScratchDirection, Timeline, ZoneKind};

/// Type d'une Note jugée.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoteKind {
    /// Note de crossfade : réussie quand la zone du Crossfader du joueur atteint la cible.
    Crossfade(CrossfadeTarget),
    Tap(Lane),
    Scratch {
        lane: Lane,
        direction: ScratchDirection,
    },
    /// Spike de crossfade : jugé comme un crossfade.
    Spike(CrossfadeTarget),
    /// Repère freestyle : aucun geste ne le juge.
    FreestyleCue(CrossfadeTarget),
}

impl NoteKind {
    /// Les Notes de crossfader, jugées sur la zone du Crossfader : crossfades et spikes.
    pub fn is_crossfader(self) -> bool {
        matches!(self, NoteKind::Crossfade(_) | NoteKind::Spike(_))
    }
}

/// Note jugée, en frames. `end` vaut `start` pour une Note simple.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Note {
    pub kind: NoteKind,
    pub start: i64,
    pub end: i64,
}

impl Note {
    /// Une Note tenue : sa fin est après son début.
    pub fn is_held(&self) -> bool {
        self.end > self.start
    }
}

/// Les Notes jouables de la Timeline, celles que le highway affiche et que le Judge juge :
/// crossfades et Notes de jeu triés par début, les crossfades d'abord à début égal (l'ordre
/// des index des golden). Dans une Zone de centre forcé, le moteur tient le Crossfader au centre (engine.md
/// §3.2) : les crossfades et spikes qui y commencent sont retirés.
pub fn playable_notes(timeline: &Timeline) -> Vec<Note> {
    let centre_force = |position: i64| {
        timeline
            .zones()
            .iter()
            .any(|z| z.kind == ZoneKind::ForcedCentre && z.contains(position))
    };
    let crossfades = timeline.crossfade_notes().iter().map(|n| Note {
        kind: NoteKind::Crossfade(n.target),
        start: n.start,
        end: n.start,
    });
    let jeu = timeline.play_notes().iter().map(|n| Note {
        kind: match n.kind {
            PlayNoteKind::Tap(lane) => NoteKind::Tap(lane),
            PlayNoteKind::Scratch { lane, direction } => NoteKind::Scratch { lane, direction },
            PlayNoteKind::Spike(target) => NoteKind::Spike(target),
            PlayNoteKind::FreestyleCue(target) => NoteKind::FreestyleCue(target),
        },
        start: n.start,
        end: n.end.unwrap_or(n.start),
    });
    let mut notes: Vec<Note> = crossfades
        .chain(jeu)
        .filter(|n| !(n.kind.is_crossfader() && centre_force(n.start)))
        .collect();
    // Tri stable : à début égal, les crossfades (venus d'abord) restent devant.
    notes.sort_by_key(|n| n.start);
    notes
}
