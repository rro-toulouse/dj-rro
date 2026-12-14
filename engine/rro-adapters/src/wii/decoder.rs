//! Décodeur pur de la platine Wii (PRD M15, ADR 0018 amendé) : `(octets, t_us) → Option<Turntable
//! State>`. Le transport natif (`hidapi`) et le transport web (WebHID, par `rro-web`) lui passent
//! les mêmes rapports : natif et web restent identiques.
//!
//! La chaîne : extension d'un rapport 0x32, correction des débordements de la platine du côté
//! monté, normalisation, Platter Speed sur une fenêtre glissante, puis filtre du dial. Le temps ne
//! vient que de `t_us` : aucune horloge, donc rien qui panique en wasm32.

use std::time::Duration;

use rro_core::TurntableState;

use super::calibration::PlatterUnwrap;
use super::{decode, normalize, Side, WiiCalibration};
use crate::platter_speed::PlatterSpeedWindow;

/// Fenêtre de la Platter Speed retenue à l'écoute (#74) : la somme des ticks de 80 ms, divisée
/// par elle (le capteur avance par pas d'environ 4 ticks).
pub const PLATTER_WINDOW: Duration = Duration::from_millis(80);

/// Identifiant d'un rapport « boutons + 8 octets d'extension ».
const REPORT_EXTENSION: u8 = 0x32;
/// Identifiant d'un rapport d'état (extension branchée ou débranchée).
const REPORT_STATUS: u8 = 0x20;

/// Les 6 octets d'extension d'un rapport 0x32 (`32 BB BB` puis l'extension), ou `None`.
/// `report` commence par l'identifiant du rapport, comme le lit hidapi.
pub fn extension(report: &[u8]) -> Option<[u8; 6]> {
    match report {
        [REPORT_EXTENSION, _, _, ext @ ..] if ext.len() >= 6 => {
            let mut out = [0u8; 6];
            out.copy_from_slice(&ext[..6]);
            Some(out)
        }
        _ => None,
    }
}

/// Décodeur à état de la platine Wii.
#[derive(Debug, Clone)]
pub struct WiiDecoder {
    calibration: WiiCalibration,
    unwrap: PlatterUnwrap,
    window: Option<PlatterSpeedWindow>,
    previous_t_us: Option<u64>,
    dial: DialFilter,
}

impl WiiDecoder {
    /// Décodeur avec la fenêtre de Platter Speed par défaut ([`PLATTER_WINDOW`]).
    pub fn new(calibration: WiiCalibration) -> Self {
        Self::with_platter_window(calibration, PLATTER_WINDOW)
    }

    /// Décodeur avec une autre fenêtre ; `ZERO` donne la vitesse rapport par rapport.
    pub fn with_platter_window(calibration: WiiCalibration, window: Duration) -> Self {
        Self {
            calibration,
            unwrap: PlatterUnwrap::default(),
            window: (!window.is_zero()).then(|| PlatterSpeedWindow::new(window)),
            previous_t_us: None,
            dial: DialFilter::default(),
        }
    }

    pub fn calibration(&self) -> &WiiCalibration {
        &self.calibration
    }

    /// Traite un rapport reçu à `t_us` (µs, monotone). `report` commence par son identifiant.
    /// Un rapport 0x32 donne un Turntable State ; un rapport d'état 0x20 (extension peut-être
    /// rebranchée) remet le décodeur à zéro ; les autres sont ignorés.
    pub fn push(&mut self, report: &[u8], t_us: u64) -> Option<TurntableState> {
        if report.first() == Some(&REPORT_STATUS) {
            self.reset();
            return None;
        }
        let mut raw = decode(extension(report)?);
        let dt = self.previous_t_us.map_or(Duration::ZERO, |p| {
            Duration::from_micros(t_us.saturating_sub(p))
        });
        self.previous_t_us = Some(t_us);
        let ticks = match self.calibration.side {
            Side::Right => &mut raw.right_platter,
            Side::Left => &mut raw.left_platter,
        };
        // |v ± 64| ≤ 96 pour v sur 6 bits : la valeur corrigée tient dans un i8.
        *ticks = self.unwrap.next(*ticks) as i8;
        let corrected = i32::from(*ticks);
        raw.dial = self.dial.push(raw.dial);
        let mut state = normalize(&raw, &self.calibration, dt);
        state.timestamp_us = t_us as i64;
        if let Some(window) = self.window.as_mut() {
            state.platter_speed = window.push(t_us, corrected) * self.calibration.turns_per_tick;
        }
        Some(state)
    }

    /// Oublie l'historique de l'extension : correction des débordements, fenêtre et dial.
    /// L'écart au rapport précédent reste mesuré, comme le faisait la boucle native.
    pub fn reset(&mut self) {
        self.unwrap.reset();
        if let Some(window) = self.window.as_mut() {
            window.reset();
        }
        self.dial = DialFilter::default();
    }
}

/// Positions du dial d'effets, qui tourne sans fin.
const DIAL_POSITIONS: i32 = 32;
/// Rapports de la médiane (environ 50 ms à 100 Hz).
const DIAL_MEDIAN: usize = 5;

/// Écart signé de `a` à `b` sur le cercle du dial, dans [−16 ; 15].
fn dial_delta(a: u8, b: u8) -> i32 {
    (i32::from(a) - i32::from(b) + DIAL_POSITIONS / 2).rem_euclid(DIAL_POSITIONS)
        - DIAL_POSITIONS / 2
}

fn dial_add(a: u8, delta: i32) -> u8 {
    (i32::from(a) + delta).rem_euclid(DIAL_POSITIONS) as u8
}

/// Filtre du dial d'effets : sous 18 environ, la platine saute souvent de plus de 8 crans d'un
/// rapport à l'autre (`docs/hardware/wii-webhid.md`). Trois étages :
/// 1. médiane circulaire des 5 derniers rapports, qui efface les sauts isolés ;
/// 2. hystérésis d'un cran : la cible ne change que si la médiane s'en écarte de 2 crans ;
/// 3. au plus [`DialFilter::MAX_STEP`] crans d'un état à l'autre vers la cible, ce qui borne les
///    sauts que la médiane laisse passer quand le bruit dure plus de 2 rapports.
#[derive(Debug, Clone, Default)]
pub struct DialFilter {
    recent: [u8; DIAL_MEDIAN],
    len: usize,
    next: usize,
    target: u8,
    output: u8,
}

impl DialFilter {
    /// Crans au plus entre deux positions filtrées consécutives (CA-6 de M15).
    pub const MAX_STEP: i32 = 2;

    /// Ajoute une position brute (0 à 31) et renvoie la position filtrée.
    pub fn push(&mut self, raw: u8) -> u8 {
        let raw = raw % DIAL_POSITIONS as u8;
        self.recent[self.next] = raw;
        self.next = (self.next + 1) % DIAL_MEDIAN;
        let first = self.len == 0;
        self.len = (self.len + 1).min(DIAL_MEDIAN);

        // Médiane sur le cercle : chaque position est vue comme un écart à la plus récente.
        let mut deltas = [0i32; DIAL_MEDIAN];
        for (delta, &position) in deltas.iter_mut().zip(&self.recent[..self.len]) {
            *delta = dial_delta(position, raw);
        }
        let deltas = &mut deltas[..self.len];
        deltas.sort_unstable();
        let median = dial_add(raw, deltas[self.len / 2]);

        if first {
            self.target = median;
            self.output = median;
            return median;
        }
        if dial_delta(median, self.target).abs() >= 2 {
            self.target = median;
        }
        let step = dial_delta(self.target, self.output).clamp(-Self::MAX_STEP, Self::MAX_STEP);
        self.output = dial_add(self.output, step);
        self.output
    }
}
