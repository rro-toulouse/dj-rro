//! Score, série, multiplicateur, Euphoria et Rewind (PRD M7a, #138) : chaque jugement passe par
//! `emit`. Portage de `Judge.Score.cs`.

use crate::{Judge, JudgeCommand, JudgeResult, JudgeResultKind};

/// Où en est l'Euphoria Phrase en cours, pour que le highway montre une phrase ratée (N7 de
/// `docs/art/notes.md`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum EuphoriaPhrase {
    /// Aucune Euphoria Phrase en cours.
    #[default]
    Hors,
    /// Une Euphoria Phrase en cours, sans Miss pour l'instant.
    EnCours,
    /// Une Euphoria Phrase en cours, ratée dès son premier Miss (rejeu compris) : elle n'ajoutera
    /// pas de segment.
    Ratee,
}

/// L'état du score d'une Partie.
#[derive(Debug, Clone, Default)]
pub(crate) struct Score {
    score: i64,
    streak: u32,
    best_streak: u32,
    euphoria_segments: u32,
    pub(crate) euphoria_active: bool,
    rewind_charges: u32,
    replaying: bool,
    commands: Vec<JudgeCommand>,
    in_phrase: bool,
    phrase_clean: bool,
    euphoria_beats_left: u32,
    /// Notes réussies d'affilée depuis la dernière charge de Rewind ou le dernier raté.
    rewind_progress: u32,
    /// Position du dernier geste de Rewind accepté : le passage rejoué va jusque-là.
    rewind_gesture: Option<i64>,
    replay_until: i64,
}

impl Judge {
    /// Score de la Partie.
    pub fn score(&self) -> i64 {
        self.score.score
    }

    /// Notes réussies d'affilée.
    pub fn streak(&self) -> u32 {
        self.score.streak
    }

    /// La plus longue série de la Partie : l'écran de fin la montre même quand la série retombe
    /// dans le même `update` (#310).
    pub fn best_streak(&self) -> u32 {
        self.score.best_streak
    }

    /// Segments d'Euphoria gagnés et pas encore dépensés.
    pub fn euphoria_segments(&self) -> u32 {
        self.score.euphoria_segments
    }

    /// L'Euphoria est en cours.
    pub fn euphoria_active(&self) -> bool {
        self.score.euphoria_active
    }

    /// Temps restants de l'Euphoria en cours, 0 sans Euphoria.
    pub fn euphoria_beats_left(&self) -> u32 {
        self.score.euphoria_beats_left
    }

    /// Charges de Rewind (une au plus).
    pub fn rewind_charges(&self) -> u32 {
        self.score.rewind_charges
    }

    /// Le passage rejoué après un Rewind est en cours : il compte double, et ses Notes ne
    /// touchent pas à la série.
    pub fn replaying(&self) -> bool {
        self.score.replaying
    }

    /// L'état de l'Euphoria Phrase en cours : il revient à [`EuphoriaPhrase::Hors`] à sa fin.
    pub fn euphoria_phrase(&self) -> EuphoriaPhrase {
        match (self.score.in_phrase, self.score.phrase_clean) {
            (false, _) => EuphoriaPhrase::Hors,
            (true, true) => EuphoriaPhrase::EnCours,
            (true, false) => EuphoriaPhrase::Ratee,
        }
    }

    /// Multiplicateur appliqué à la prochaine Note réussie : ×1 à ×4 selon la série, doublé
    /// pendant l'Euphoria ou le passage rejoué (sans cumul).
    pub fn multiplier(&self) -> u32 {
        let s = &self.score;
        let m = 1 + self
            .config
            .multiplier_steps
            .iter()
            .filter(|&&step| s.streak >= step)
            .count() as u32;
        if s.euphoria_active || s.replaying {
            2 * m
        } else {
            m
        }
    }

    /// Les commandes demandées depuis le dernier appel, dans l'ordre.
    pub fn take_commands(&mut self) -> Vec<JudgeCommand> {
        std::mem::take(&mut self.score.commands)
    }

    /// Le geste demande le Rewind s'il y a une charge (ADR 0008).
    pub(crate) fn on_rewind_gesture(&mut self, position: i64) {
        let s = &mut self.score;
        if s.rewind_charges == 0 {
            return;
        }
        s.rewind_charges = 0;
        s.rewind_gesture = Some(position);
        s.commands.push(JudgeCommand::TriggerRewind);
    }

    /// Le moteur a sauté au Checkpoint : les Notes à partir de lui se rejouent.
    pub(crate) fn on_rewind_done(&mut self, checkpoint: i64) {
        for (judged, note) in self.judged.iter_mut().zip(&self.notes) {
            if note.start >= checkpoint {
                *judged = false;
            }
        }
        let notes = &self.notes;
        self.holds.retain(|&i| notes[i].start < checkpoint);
        let s = &mut self.score;
        if let Some(gesture) = s.rewind_gesture.take() {
            s.replaying = true;
            s.replay_until = gesture;
        }
    }

    pub(crate) fn end_replay_after(&mut self, position: i64) {
        let s = &mut self.score;
        if s.replaying && position > s.replay_until {
            s.replaying = false;
        }
    }

    /// Un temps de la Beat Grid : chaque Note tenue encore tenue rapporte ses points, et
    /// l'Euphoria avance.
    pub(crate) fn on_beat(&mut self) {
        let points = self.config.hold_points_per_beat
            * i64::from(self.multiplier())
            * self.holds.len() as i64;
        let s = &mut self.score;
        s.score += points;
        if s.euphoria_active {
            s.euphoria_beats_left = s.euphoria_beats_left.saturating_sub(1);
            if s.euphoria_beats_left == 0 {
                s.euphoria_active = false;
                s.commands.push(JudgeCommand::SetEuphoria(false));
            }
        }
    }

    pub(crate) fn on_phrase_start(&mut self) {
        self.score.in_phrase = true;
        self.score.phrase_clean = true;
    }

    /// Une Euphoria Phrase jouée sans Miss ajoute un segment.
    pub(crate) fn on_phrase_end(&mut self) {
        let s = &mut self.score;
        if s.in_phrase && s.phrase_clean && s.euphoria_segments < self.config.euphoria_max_segments
        {
            s.euphoria_segments += 1;
        }
        s.in_phrase = false;
    }

    /// Le bouton active l'Euphoria s'il y a au moins un segment : tous sont dépensés.
    pub(crate) fn on_euphoria_button(&mut self) {
        let s = &mut self.score;
        if s.euphoria_active || s.euphoria_segments == 0 {
            return;
        }
        s.euphoria_active = true;
        s.euphoria_beats_left = s.euphoria_segments * self.config.euphoria_beats_per_segment;
        s.euphoria_segments = 0;
        s.commands.push(JudgeCommand::SetEuphoria(true));
    }

    pub(crate) fn emit(&mut self, results: &mut Vec<JudgeResult>, r: JudgeResult) {
        results.push(r);
        match r.kind {
            JudgeResultKind::Perfect | JudgeResultKind::Good => {
                let s = &mut self.score;
                if !s.replaying {
                    s.streak += 1;
                    s.best_streak = s.best_streak.max(s.streak);
                    s.rewind_progress += 1;
                    if s.rewind_progress >= self.config.rewind_streak && s.rewind_charges == 0 {
                        s.rewind_charges = 1;
                        s.rewind_progress = 0;
                    }
                }
                let points = if r.kind == JudgeResultKind::Perfect {
                    self.config.perfect_points
                } else {
                    self.config.good_points
                };
                // Le multiplicateur compte déjà la Note qui vient d'allonger la série.
                self.score.score += points * i64::from(self.multiplier());
            }
            JudgeResultKind::Miss => {
                let s = &mut self.score;
                if !s.replaying {
                    s.streak = 0;
                    s.rewind_progress = 0;
                }
                s.phrase_clean = false;
            }
            JudgeResultKind::Stray => {
                let s = &mut self.score;
                if !s.replaying {
                    s.streak = 0;
                    s.rewind_progress = 0;
                }
            }
            JudgeResultKind::HoldComplete | JudgeResultKind::HoldBroken => {}
        }
    }
}
