//! Le Chart généré (ADR 0016) : les trois Stems d'un Mix entrent, ses Charts sortent. La page s'en
//! sert dans un Web Worker, l'analyse est trop longue pour le thread principal.

use rro_core::Difficulty;
use rro_import::chart_genere::{Analyse, ErreurAnalyse, StemMono};

use crate::erreurs::Erreur;

/// Ce que la façade garde d'un Import en cours.
#[derive(Default)]
pub(crate) struct Generateur {
    /// Le PCM du Stem en cours d'écriture.
    pcm: Vec<f32>,
    /// Les Stems green, blue et red réduits, jusqu'à une analyse réussie.
    stems: [Option<StemMono>; 3],
    analyse: Option<Analyse>,
    pub(crate) chart: String,
}

impl Generateur {
    pub(crate) fn stem_alloc(&mut self, frames: usize) -> *mut f32 {
        self.pcm = vec![0.0; 2 * frames];
        self.pcm.as_mut_ptr()
    }

    pub(crate) fn stem_add(&mut self, lane: u32) -> Result<(), Erreur> {
        let pcm = std::mem::take(&mut self.pcm);
        let stem = self
            .stems
            .get_mut(lane as usize)
            .ok_or_else(|| Erreur::lane_inconnue(lane))?;
        *stem = Some(StemMono::depuis_stereo(&pcm));
        self.analyse = None;
        self.chart.clear();
        Ok(())
    }

    /// `bpm` à 0 : le tempo est détecté dans red.
    pub(crate) fn analyser(&mut self, bpm: f64) -> Result<(), Erreur> {
        let [Some(green), Some(blue), Some(red)] = &self.stems else {
            let lane = self.stems.iter().position(Option::is_none).unwrap_or(0);
            return Err(Erreur::stem_manquant(lane as u32));
        };
        let impose = (bpm != 0.0).then_some(bpm);
        self.analyse =
            Some(Analyse::nouvelle(green, blue, red, impose).map_err(|e| refus(e, bpm))?);
        self.stems = Default::default();
        Ok(())
    }

    pub(crate) fn changer_bpm(&mut self, bpm: f64) -> Result<(), Erreur> {
        let analyse = self.analyse.as_mut().ok_or_else(Erreur::analyse_absente)?;
        analyse.changer_bpm(bpm).map_err(|e| refus(e, bpm))
    }

    pub(crate) fn generer(&mut self, difficulte: u32) -> Result<(), Erreur> {
        let analyse = self.analyse.as_ref().ok_or_else(Erreur::analyse_absente)?;
        let d = (difficulte as usize)
            .checked_sub(1)
            .and_then(|i| Difficulty::ALL.get(i).copied())
            .ok_or_else(|| Erreur::difficulte_inconnue(difficulte))?;
        self.chart = analyse.chart(d);
        Ok(())
    }

    pub(crate) fn bpm(&self) -> f64 {
        self.analyse.as_ref().map_or(0.0, Analyse::bpm)
    }

    pub(crate) fn tempo_instable(&self) -> bool {
        self.analyse.as_ref().is_some_and(Analyse::tempo_instable)
    }
}

fn refus(e: ErreurAnalyse, bpm: f64) -> Erreur {
    match e {
        ErreurAnalyse::TempoIntrouvable => Erreur::tempo_introuvable(),
        ErreurAnalyse::BpmInvalide => Erreur::bpm_invalide(bpm),
        ErreurAnalyse::TropCourt => Erreur::mix_trop_court(),
        ErreurAnalyse::DureesDifferentes => Erreur::stems_de_durees_differentes(),
    }
}
