use rro_core::{buttons, TurntableState};

use super::{Ps3Calibration, REPORT_LEN};
use crate::circular::CircularMedian;
use crate::ReportDecoder;

/// Positions du dial d'effets, qui tourne sans fin.
const DIAL_POSITIONS: i32 = 1024;
/// Rapports de la médiane du dial (50 ms à 100 Hz, soit environ 20 ms de retard).
const DIAL_MEDIAN: usize = 5;
/// Écart que la médiane doit dépasser pour entraîner le dial : au repos, le bruit fait 15 positions.
const DIAL_HYSTERESIS: i32 = 8;

/// Crossfader et dial d'une platine éteinte : le dongle continue d'envoyer un état neutre. Allumée,
/// leur bruit ne les laisse jamais figés plus de 32 ms (`docs/hardware/ps3-webhid.md`).
const OFF_POSITION: u16 = 512;
/// Durée de l'état neutre au bout de laquelle la platine est éteinte.
const OFF_AFTER_US: u64 = 500_000;

/// Octet et masque de chaque bouton. Un seul plateau est monté : les deux côtés sont réunis.
const BUTTONS: [(usize, u8, u32); 6] = [
    (23, 0x11, buttons::GREEN),
    (23, 0x22, buttons::RED),
    (23, 0x44, buttons::BLUE),
    (0, 0x08, buttons::EUPHORIA),
    // Start et select.
    (1, 0x02, buttons::PLUS),
    (1, 0x01, buttons::MINUS),
];

/// Décodeur de la platine PS3.
#[derive(Debug, Clone)]
pub struct Ps3Decoder {
    calibration: Ps3Calibration,
    /// Crossfader et dial normalisés du dernier rapport qui n'était pas neutre ; `None` tant que la
    /// platine est éteinte.
    last: Option<(f32, f32)>,
    neutral_since: Option<u64>,
    dial: DialFilter,
}

impl Ps3Decoder {
    pub fn new(calibration: Ps3Calibration) -> Self {
        Self {
            calibration,
            last: None,
            neutral_since: None,
            dial: DialFilter::new(),
        }
    }

    /// La platine est allumée. Le dongle, lui, envoie des rapports dans les deux cas.
    pub fn is_on(&self) -> bool {
        self.last.is_some()
    }

    /// Crossfader et dial normalisés. Un état neutre garde les précédents, pour que le Crossfader
    /// ne saute pas au centre avant que la platine soit dite éteinte.
    fn positions(&mut self, crossfader: u16, dial: u16, t_us: u64) -> Option<(f32, f32)> {
        if (crossfader, dial) == (OFF_POSITION, OFF_POSITION) {
            let since = *self.neutral_since.get_or_insert(t_us);
            if t_us.saturating_sub(since) >= OFF_AFTER_US {
                self.last = None;
                self.dial = DialFilter::new();
            }
        } else {
            self.neutral_since = None;
            self.last = Some((
                self.crossfader(crossfader),
                self.dial.push(i32::from(dial)) as f32 / DIAL_POSITIONS as f32,
            ));
        }
        self.last
    }

    fn platter_speed(&self, report: &[u8; REPORT_LEN]) -> f32 {
        // Le plateau absent reste à 128.
        let units = i32::from(report[5]) + i32::from(report[6]) - 256;
        if units.unsigned_abs() <= u32::from(self.calibration.dead_zone) {
            0.0
        } else if units > 0 {
            units as f32 * self.calibration.turns_per_unit_clockwise
        } else {
            units as f32 * self.calibration.turns_per_unit_anticlockwise
        }
    }

    fn crossfader(&self, position: u16) -> f32 {
        let min = f32::from(self.calibration.crossfader_min);
        let max = f32::from(self.calibration.crossfader_max);
        if max <= min {
            return 0.0;
        }
        ((f32::from(position) - min) / (max - min)).clamp(0.0, 1.0) * 2.0 - 1.0
    }
}

impl ReportDecoder for Ps3Decoder {
    fn push(&mut self, report: &[u8], t_us: u64) -> Option<TurntableState> {
        let report: &[u8; REPORT_LEN] = report.try_into().ok()?;
        let ten_bits = |i: usize| u16::from_le_bytes([report[i], report[i + 1]]) & 0x3FF;
        let (crossfader, effects_dial) = self.positions(ten_bits(21), ten_bits(19), t_us)?;
        Some(TurntableState {
            platter_speed: self.platter_speed(report),
            buttons: BUTTONS
                .iter()
                .filter(|(byte, mask, _)| report[*byte] & mask != 0)
                .fold(0, |bits, (_, _, bit)| bits | bit),
            crossfader,
            effects_dial,
            timestamp_us: t_us as i64,
        })
    }
}

/// Filtre du dial d'effets : la médiane circulaire efface les sauts isolés, puis l'hystérésis le
/// fige au repos. L'écart se mesure depuis la sortie, pas depuis le dernier rapport : au passage par
/// zéro, un saut d'un demi-cercle tromperait la médiane.
#[derive(Debug, Clone)]
struct DialFilter {
    median: CircularMedian<DIAL_MEDIAN>,
    output: Option<i32>,
}

impl DialFilter {
    fn new() -> Self {
        Self {
            median: CircularMedian::new(DIAL_POSITIONS),
            output: None,
        }
    }

    fn push(&mut self, raw: i32) -> i32 {
        let pivot = self.output.unwrap_or(raw);
        let delta = self.median.push(raw, pivot);
        let step = delta - delta.clamp(-DIAL_HYSTERESIS, DIAL_HYSTERESIS);
        let output = (pivot + step).rem_euclid(DIAL_POSITIONS);
        self.output = Some(output);
        output
    }
}
