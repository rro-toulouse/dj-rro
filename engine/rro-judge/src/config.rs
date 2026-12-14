//! Réglages du Judge (PRD M7a), par défaut ceux du C#.

use rro_core::Difficulty;

/// Réglages du Judge. Fenêtres et durées en frames à 48 kHz.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JudgeConfig {
    /// Écart maximal d'un Perfect (2 400 = 50 ms).
    pub perfect_window: i64,
    /// Écart maximal d'un Good (4 800 = 100 ms) ; au-delà, la Note est manquée.
    pub good_window: i64,
    /// Points de base d'une Note réussie, avant le multiplicateur.
    pub perfect_points: i64,
    pub good_points: i64,
    /// Points d'une Note tenue à chaque temps où elle est tenue, avant le multiplicateur.
    pub hold_points_per_beat: i64,
    /// Durée sans mouvement de platine qui casse un scratch tenu (4 800 = 100 ms). Au demi-tour,
    /// la platine passe par l'arrêt une dizaine de ms : ce n'est pas un arrêt.
    pub scratch_still_grace: i64,
    /// Séries qui font passer le multiplicateur à ×2, ×3, ×4.
    pub multiplier_steps: Vec<u32>,
    /// Segments d'Euphoria au plus.
    pub euphoria_max_segments: u32,
    /// Durée de l'Euphoria par segment, en temps (16 = 4 mesures de 4/4).
    pub euphoria_beats_per_segment: u32,
    /// Notes réussies d'affilée qui donnent une charge de Rewind (60 : la valeur d'Expert).
    pub rewind_streak: u32,
}

impl Default for JudgeConfig {
    fn default() -> Self {
        Self {
            perfect_window: 2_400,
            good_window: 4_800,
            perfect_points: 100,
            good_points: 50,
            hold_points_per_beat: 25,
            scratch_still_grace: 4_800,
            multiplier_steps: vec![8, 16, 24],
            euphoria_max_segments: 3,
            euphoria_beats_per_segment: 16,
            rewind_streak: 60,
        }
    }
}

impl JudgeConfig {
    /// Réglages par défaut d'une Difficulté : la série du Rewind vaut 20 (Beginner), 40 (Easy,
    /// Medium), 50 (Hard) ou 60 (Expert), d'après les guides du jeu (PRD M7a).
    pub fn for_difficulty(difficulty: Difficulty) -> Self {
        let rewind_streak = match difficulty {
            Difficulty::Beginner => 20,
            Difficulty::Easy | Difficulty::Medium => 40,
            Difficulty::Hard => 50,
            Difficulty::Expert => 60,
        };
        Self {
            rewind_streak,
            ..Self::default()
        }
    }
}
