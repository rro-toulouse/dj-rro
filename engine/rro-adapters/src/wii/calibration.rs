//! Calculs de calibration de la platine à partir de rapports capturés (`rro-cli wii-calibrate`).
//! Fonctions pures, testées sur les captures de `engine/tests/hardware/wii/`.

use super::{CaptureRecord, RawTurntable, Side};

/// Somme des |ticks| en deçà de laquelle une platine est considérée comme immobile.
const MOVEMENT_THRESHOLD: i32 = 20;

/// Côté de la platine qui a tourné, ou `None` si aucune n'a vraiment bougé.
pub fn detect_side(reports: &[RawTurntable]) -> Option<Side> {
    let total =
        |f: fn(&RawTurntable) -> i8| -> i32 { reports.iter().map(|r| i32::from(f(r)).abs()).sum() };
    let droite = total(|r| r.right_platter);
    let gauche = total(|r| r.left_platter);
    if droite.max(gauche) < MOVEMENT_THRESHOLD {
        None
    } else if droite >= gauche {
        Some(Side::Right)
    } else {
        Some(Side::Left)
    }
}

/// Valeurs minimale et maximale du crossfader observées.
pub fn crossfader_bounds(reports: &[RawTurntable]) -> Option<(u8, u8)> {
    let min = reports.iter().map(|r| r.crossfader).min()?;
    let max = reports.iter().map(|r| r.crossfader).max()?;
    Some((min, max))
}

/// Cadence moyenne des rapports, d'après leurs horodatages.
pub fn report_rate_hz(records: &[CaptureRecord]) -> Option<f32> {
    let (premier, dernier) = (records.first()?, records.last()?);
    let intervalles = records.len().checked_sub(1).filter(|&n| n > 0)?;
    let duree_us = dernier.t_us.checked_sub(premier.t_us).filter(|&d| d > 0)?;
    Some(intervalles as f32 * 1e6 / duree_us as f32)
}

/// Correction des débordements de la platine, rapport par rapport : au-delà de ±31 ticks par
/// rapport, la valeur sur 6 bits change de signe (+34 se lit −30). Parmi `v`, `v + 64` et
/// `v − 64`, on garde la plus proche de la valeur corrigée précédente, **à condition qu'elle reste
/// plausible** (au plus `MAX_TICKS` par rapport) : sans cette borne, un arrêt brusque après un coup
/// vif faisait lire un petit rebond comme −62, puis la correction restait bloquée à −64 (séance
/// d'écoute de #90).
pub const MAX_TICKS: i32 = 47;
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct PlatterUnwrap {
    previous: i32,
}

impl PlatterUnwrap {
    /// Corrige les ticks bruts d'un rapport.
    pub fn next(&mut self, ticks: i8) -> i32 {
        let v = i32::from(ticks);
        // La lecture brute (|v| ≤ 32) est toujours plausible : il y a au moins un candidat.
        let corrected = [v, v + 64, v - 64]
            .into_iter()
            .filter(|c| c.abs() <= MAX_TICKS)
            .min_by_key(|c| (c - self.previous).abs())
            .unwrap_or(v);
        self.previous = corrected;
        corrected
    }

    /// Oublie la valeur précédente (extension rebranchée) : la référence repart de 0.
    pub fn reset(&mut self) {
        self.previous = 0;
    }
}

/// Corrige les débordements d'une suite de ticks bruts (voir [`PlatterUnwrap`]).
pub fn unwrap_ticks(ticks: &[i8]) -> Vec<i32> {
    let mut unwrap = PlatterUnwrap::default();
    ticks.iter().map(|&t| unwrap.next(t)).collect()
}

/// Somme des ticks corrigés (voir [`PlatterUnwrap`]) de la platine du côté `side`.
pub fn platter_ticks(reports: &[RawTurntable], side: Side) -> i32 {
    let mut unwrap = PlatterUnwrap::default();
    reports
        .iter()
        .map(|r| match side {
            Side::Right => r.right_platter,
            Side::Left => r.left_platter,
        })
        .map(|t| unwrap.next(t))
        .sum()
}

/// Tours par tick, pour `turns` tours complets qui ont donné `ticks` ticks (le signe ne compte
/// pas). `None` si la platine n'a pas bougé.
pub fn turns_per_tick(turns: f32, ticks: i32) -> Option<f32> {
    (ticks != 0).then(|| turns / ticks.unsigned_abs() as f32)
}

/// Vrai si aucun bouton n'est vu appuyé : au repos, cela confirme la polarité des boutons.
pub fn idle_buttons_released(reports: &[RawTurntable]) -> bool {
    reports.iter().all(|r| r.buttons == Default::default())
}
