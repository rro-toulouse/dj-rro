//! Platter Speed sur fenêtre glissante, partagée par la platine Wii et le jog MIDI (constat de la
//! séance d'écoute de #74).
//!
//! Le capteur de la platine avance par pas d'environ 4 ticks : à vitesse lente, la plupart des
//! rapports valent 0, et la vitesse d'un rapport isolé retombe presque toujours à 0. Chaque état
//! publie donc la somme des ticks des `window` dernières µs, divisée par `window` : il résume le
//! mouvement récent, et le moteur peut ne garder que le dernier état reçu sans rien perdre.

use std::collections::VecDeque;
use std::time::Duration;

/// Fenêtre glissante de ticks horodatés.
#[derive(Debug, Clone)]
pub struct PlatterSpeedWindow {
    window_us: u64,
    reports: VecDeque<(u64, i32)>,
    sum: i32,
}

impl PlatterSpeedWindow {
    pub fn new(window: Duration) -> Self {
        Self {
            window_us: (window.as_micros() as u64).max(1),
            reports: VecDeque::new(),
            sum: 0,
        }
    }

    /// Ajoute les ticks (corrigés) d'un rapport reçu à `t_us`, et renvoie la vitesse en ticks/s
    /// sur la fenêtre `]t_us − window ; t_us]`.
    pub fn push(&mut self, t_us: u64, ticks: i32) -> f32 {
        self.reports.push_back((t_us, ticks));
        self.sum += ticks;
        while let Some(&(t, old)) = self.reports.front() {
            if t + self.window_us > t_us {
                break;
            }
            self.sum -= old;
            self.reports.pop_front();
        }
        self.sum as f32 * 1_000_000.0 / self.window_us as f32
    }

    /// Vide la fenêtre (extension Wii rebranchée).
    pub fn reset(&mut self) {
        self.reports.clear();
        self.sum = 0;
    }
}
