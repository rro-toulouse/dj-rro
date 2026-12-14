//! Jugement des Notes (PRD M7a, #137) à partir des Engine Events d'input : le moteur publie, le
//! Judge juge (ADR 0001). Portage de `Judge.cs`.

use rro_core::{
    CrossfadeTarget, CrossfaderZone, EngineEvent, EngineEventKind, Lane, PlatterMotion,
    ScratchDirection, ZoneKind,
};

use crate::{JudgeConfig, Note, NoteKind};

/// Résultat du jugement d'une Note, ou d'un appui qui ne correspond à aucune Note.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JudgeResultKind {
    Perfect,
    Good,
    Miss,
    /// Appui sur un bouton de Lane sans Note à jouer : casse la série, sans retirer de points.
    Stray,
    /// Une Note tenue a été tenue jusqu'à sa fin.
    HoldComplete,
    /// Une Note tenue a été lâchée avant sa fin.
    HoldBroken,
}

/// Un jugement.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct JudgeResult {
    pub kind: JudgeResultKind,
    /// Index de la Note dans la liste donnée au Judge ; `None` pour un appui en trop.
    pub note: Option<usize>,
    /// Position du jugement sur la Timeline, en frames.
    pub position: i64,
    /// Écart entre le geste et la Note, en frames (négatif : en avance) ; 0 sans geste.
    pub offset: i64,
}

/// Commande que le Judge demande au moteur (ADR 0008) : l'application la lui transmet.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JudgeCommand {
    /// Activer (`true`) ou couper (`false`) l'Euphoria.
    SetEuphoria(bool),
    TriggerRewind,
}

/// Les Lanes qui ont un Deck, donc des scratchs, dans l'ordre où la platine les juge.
const SCRATCH_LANES: [Lane; 2] = [Lane::Green, Lane::Blue];

/// Un ensemble de Lanes.
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct Lanes([bool; 3]);

impl Lanes {
    fn index(lane: Lane) -> usize {
        match lane {
            Lane::Green => 0,
            Lane::Blue => 1,
            Lane::Red => 2,
        }
    }

    fn set(&mut self, lane: Lane, on: bool) {
        self.0[Self::index(lane)] = on;
    }

    fn contains(&self, lane: Lane) -> bool {
        self.0[Self::index(lane)]
    }
}

/// Le Judge d'une Partie : ses Notes (`playable_notes`), triées par position, et ses réglages.
#[derive(Debug, Clone)]
pub struct Judge {
    pub(crate) notes: Vec<Note>,
    pub(crate) config: JudgeConfig,
    /// Note jugée sur son début (réussie ou manquée).
    pub(crate) judged: Vec<bool>,
    /// Notes tenues réussies dont la fin n'est pas encore atteinte, par index.
    pub(crate) holds: Vec<usize>,
    /// Lanes dont une Zone de scratch est en cours.
    scratch_zones: Lanes,
    /// Boutons de Lane tenus.
    held_buttons: Lanes,
    /// Position où la platine s'est arrêtée, `None` si elle tourne.
    still_since: Option<i64>,
    /// Zone du Crossfader du joueur ; au centre au départ, comme dans le moteur.
    player_zone: CrossfaderZone,
    pub(crate) score: crate::score::Score,
}

impl Judge {
    pub fn new(notes: Vec<Note>, config: JudgeConfig) -> Self {
        let judged = vec![false; notes.len()];
        Self {
            notes,
            config,
            judged,
            holds: Vec::new(),
            scratch_zones: Lanes::default(),
            held_buttons: Lanes::default(),
            still_since: None,
            player_zone: CrossfaderZone::Centre,
            score: Default::default(),
        }
    }

    /// Les Notes jugées, dans l'ordre de leurs index.
    pub fn notes(&self) -> &[Note] {
        &self.notes
    }

    /// Traite les Engine Events dans l'ordre, puis clôt ce qui est passé à `song_position`. Rend
    /// les jugements produits, dans l'ordre où ils tombent.
    pub fn update(&mut self, events: &[EngineEvent], song_position: i64) -> Vec<JudgeResult> {
        let mut results = Vec::new();
        for e in events {
            // L'événement prouve que le temps a atteint sa position.
            self.close_until(e.position, &mut results);
            self.handle(e, &mut results);
        }
        self.close_until(song_position, &mut results);
        results
    }

    /// Une Note dont la fenêtre est passée sans geste est manquée, à la fin de sa fenêtre. Un
    /// crossfade ou un spike vers la zone où est déjà le joueur est réussi à son passage.
    fn close_until(&mut self, position: i64, results: &mut Vec<JudgeResult>) {
        self.end_replay_after(position);
        // Platine arrêtée depuis plus que le délai de grâce : les scratchs tenus sont cassés à
        // l'instant de l'arrêt.
        if let Some(since) = self.still_since {
            if since + self.config.scratch_still_grace <= position {
                self.break_holds(
                    since,
                    |n| matches!(n.kind, NoteKind::Scratch { .. }) && n.end > since,
                    results,
                );
                self.still_since = None;
            }
        }
        // Une Note tenue encore tenue à sa fin est complète. Un scratch dont la platine s'est
        // arrêtée avant la fin attend de savoir si l'arrêt dure.
        let mut h = 0;
        while h < self.holds.len() {
            let i = self.holds[h];
            let note = self.notes[i];
            let en_suspens = matches!(note.kind, NoteKind::Scratch { .. })
                && self.still_since.is_some_and(|since| since < note.end);
            if note.end <= position && !en_suspens {
                self.holds.remove(h);
                self.emit(
                    results,
                    result(JudgeResultKind::HoldComplete, i, note.end, 0),
                );
            } else {
                h += 1;
            }
        }
        for i in 0..self.notes.len() {
            let note = self.notes[i];
            if self.judged[i] {
                continue;
            }
            // Pendant l'Euphoria, le moteur crossfade à la place du joueur (engine.md §10.2).
            if let NoteKind::Crossfade(target) | NoteKind::Spike(target) = note.kind {
                if (reached(target, self.player_zone) || self.score.euphoria_active)
                    && note.start <= position
                {
                    self.hit(i, note.start, results);
                    continue;
                }
            }
            let closes = note.start + self.config.good_window;
            if closes < position {
                self.judged[i] = true;
                self.emit(results, result(JudgeResultKind::Miss, i, closes, 0));
            }
        }
    }

    fn handle(&mut self, e: &EngineEvent, results: &mut Vec<JudgeResult>) {
        let position = e.position;
        match e.kind {
            EngineEventKind::ButtonUp(lane) => {
                self.held_buttons.set(lane, false);
                // Lâcher le bouton casse les Notes tenues de la Lane, tap ou scratch.
                self.break_holds(position, |n| note_lane(n) == Some(lane), results);
            }
            EngineEventKind::ScratchMotion(PlatterMotion::Still) => {
                // Une platine arrêtée casse les scratchs tenus, si l'arrêt dure (close_until) ;
                // un changement de sens, non.
                self.still_since.get_or_insert(position);
            }
            EngineEventKind::CrossfaderZone(zone) => {
                self.player_zone = zone;
                let i = self.closest(position, |n| match n.kind {
                    NoteKind::Crossfade(target) | NoteKind::Spike(target) => reached(target, zone),
                    _ => false,
                });
                if let Some(i) = i {
                    self.hit(i, position, results);
                }
            }
            EngineEventKind::ScratchMotion(motion) => {
                self.still_since = None;
                // Le sens de la platine n'a pas de Lane : c'est le bouton tenu qui la donne
                // (condition audio du Scratch).
                for lane in SCRATCH_LANES {
                    if !self.held_buttons.contains(lane) {
                        continue;
                    }
                    let i = self.closest(position, |n| match n.kind {
                        NoteKind::Scratch { lane: l, direction } => {
                            l == lane && matches_direction(direction, motion)
                        }
                        _ => false,
                    });
                    if let Some(i) = i {
                        self.hit(i, position, results);
                    }
                }
            }
            EngineEventKind::ButtonDown(lane) => {
                self.held_buttons.set(lane, true);
                if let Some(i) = self.closest(position, |n| n.kind == NoteKind::Tap(lane)) {
                    self.hit(i, position, results);
                } else if !self.scratch_zones.contains(lane)
                    && self.closest(position, |n| is_scratch_of(n, lane)).is_none()
                {
                    // Tenir le bouton fait partie du scratch : pas d'appui en trop dans une Zone
                    // de scratch active de la Lane, ni près d'une Note de scratch de la Lane.
                    self.emit(
                        results,
                        JudgeResult {
                            kind: JudgeResultKind::Stray,
                            note: None,
                            position,
                            offset: 0,
                        },
                    );
                }
            }
            EngineEventKind::ZoneEnter {
                kind: ZoneKind::Scratch,
                lane,
            } => self.scratch_zones.set(lane, true),
            EngineEventKind::ZoneExit {
                kind: ZoneKind::Scratch,
                lane,
            } => self.scratch_zones.set(lane, false),
            EngineEventKind::Beat => self.on_beat(),
            EngineEventKind::ZoneEnter {
                kind: ZoneKind::Euphoria,
                ..
            } => self.on_phrase_start(),
            EngineEventKind::ZoneExit {
                kind: ZoneKind::Euphoria,
                ..
            } => self.on_phrase_end(),
            EngineEventKind::EuphoriaButton(true) => self.on_euphoria_button(),
            EngineEventKind::RewindGesture => self.on_rewind_gesture(position),
            EngineEventKind::RewindDone(_) => self.on_rewind_done(position),
            _ => {}
        }
    }

    /// La Note non jugée la plus proche de `position`, dans la fenêtre, qui satisfait `accepts` ;
    /// à écart égal, la plus ancienne.
    fn closest(&self, position: i64, accepts: impl Fn(&Note) -> bool) -> Option<usize> {
        let mut best = None;
        let mut best_gap = i64::MAX;
        for (i, note) in self.notes.iter().enumerate() {
            if self.judged[i] || !accepts(note) {
                continue;
            }
            let gap = (position - note.start).abs();
            if gap <= self.config.good_window && gap < best_gap {
                best = Some(i);
                best_gap = gap;
            }
        }
        best
    }

    fn break_holds(
        &mut self,
        position: i64,
        concerned: impl Fn(&Note) -> bool,
        results: &mut Vec<JudgeResult>,
    ) {
        let mut h = 0;
        while h < self.holds.len() {
            let i = self.holds[h];
            if concerned(&self.notes[i]) {
                self.holds.remove(h);
                self.emit(results, result(JudgeResultKind::HoldBroken, i, position, 0));
            } else {
                h += 1;
            }
        }
    }

    fn hit(&mut self, i: usize, position: i64, results: &mut Vec<JudgeResult>) {
        self.judged[i] = true;
        if self.notes[i].is_held() {
            self.holds.push(i);
        }
        let offset = position - self.notes[i].start;
        let kind = if offset.abs() <= self.config.perfect_window {
            JudgeResultKind::Perfect
        } else {
            JudgeResultKind::Good
        };
        self.emit(results, result(kind, i, position, offset));
    }
}

fn result(kind: JudgeResultKind, note: usize, position: i64, offset: i64) -> JudgeResult {
    JudgeResult {
        kind,
        note: Some(note),
        position,
        offset,
    }
}

/// La Lane d'un tap ou d'un scratch.
fn note_lane(note: &Note) -> Option<Lane> {
    match note.kind {
        NoteKind::Tap(lane) | NoteKind::Scratch { lane, .. } => Some(lane),
        _ => None,
    }
}

fn is_scratch_of(note: &Note, lane: Lane) -> bool {
    matches!(note.kind, NoteKind::Scratch { lane: l, .. } if l == lane)
}

/// La zone du Crossfader `zone` est la cible `target`.
fn reached(target: CrossfadeTarget, zone: CrossfaderZone) -> bool {
    matches!(
        (target, zone),
        (CrossfadeTarget::Green, CrossfaderZone::Green)
            | (CrossfadeTarget::Centre, CrossfaderZone::Centre)
            | (CrossfadeTarget::Blue, CrossfaderZone::Blue)
    )
}

fn matches_direction(expected: ScratchDirection, motion: PlatterMotion) -> bool {
    matches!(
        (expected, motion),
        (ScratchDirection::Any, _)
            | (ScratchDirection::Up, PlatterMotion::Up)
            | (ScratchDirection::Down, PlatterMotion::Down)
    )
}
