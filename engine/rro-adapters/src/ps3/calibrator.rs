use super::RawReport;

/// Au-delà, les rapports se sont interrompus (platine éteinte, page figée) : la vitesse n'est pas
/// connue entre les deux. Le plus grand écart vu sur 10 minutes est de 62 ms.
const MAX_GAP_US: u64 = 100_000;

/// Ce qu'une étape de la calibration a vu.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Ps3Measure {
    /// Rapports lus d'une platine allumée.
    pub reports: u32,
    /// Plus grande vitesse du plateau, en unités, dans un sens ou l'autre.
    pub platter_peak: u32,
    /// Positions extrêmes du Crossfader, de 0 à 1023 ; 0 sans rapport.
    pub crossfader_min: u32,
    pub crossfader_max: u32,
    /// Vitesse du plateau cumulée sur le temps, en unités·s, + = sens horaire : proportionnelle aux
    /// tours faits.
    pub platter_unit_seconds: f32,
}

/// Mesure de la calibration guidée : les rapports bruts d'une étape entrent, une [`Ps3Measure`] sort.
#[derive(Debug, Clone, Default)]
pub struct Ps3Calibrator {
    dead_zone: u8,
    measure: Ps3Measure,
    /// Vitesse cumulée, en unités·µs : exacte, quelle que soit la durée.
    cumulated: i64,
    previous_us: Option<u64>,
}

impl Ps3Calibrator {
    /// Commence une étape. Comme dans le décodeur, une vitesse d'au plus `dead_zone` unités compte
    /// pour un plateau immobile.
    pub fn start(&mut self, dead_zone: u8) {
        *self = Self {
            dead_zone,
            ..Self::default()
        };
    }

    /// Lit un rapport reçu à `t_us` (µs, monotone). Ceux d'une platine éteinte sont ignorés.
    pub fn push(&mut self, report: &[u8], t_us: u64) {
        let Some(raw) = RawReport::read(report).filter(|r| !r.is_neutral()) else {
            return;
        };
        let m = &mut self.measure;
        let crossfader = u32::from(raw.crossfader);
        m.crossfader_min = match m.reports {
            0 => crossfader,
            _ => m.crossfader_min.min(crossfader),
        };
        m.crossfader_max = m.crossfader_max.max(crossfader);
        m.reports += 1;
        m.platter_peak = m.platter_peak.max(raw.platter.unsigned_abs());

        let elapsed = self.previous_us.map_or(0, |p| t_us.saturating_sub(p));
        self.previous_us = Some(t_us);
        if elapsed <= MAX_GAP_US && raw.platter.unsigned_abs() > u32::from(self.dead_zone) {
            self.cumulated += i64::from(raw.platter) * elapsed as i64;
            m.platter_unit_seconds = (self.cumulated as f64 / 1e6) as f32;
        }
    }

    pub fn measure(&self) -> Ps3Measure {
        self.measure
    }
}
