//! Le Chart généré : un premier jet, un par Difficulté, tiré des trois Stems d'un Mix. Portage de
//! `tools/auto-chart.py`, dont les règles sont décrites dans `docs/import/auto-chart.md`.
//!
//! L'analyse ([`Analyse::nouvelle`]) est longue et ne se fait qu'une fois. Corriger le BPM
//! ([`Analyse::changer_bpm`]) et générer un Chart ([`Analyse::chart`]) sont immédiats.

mod generation;
mod signal;
mod tempo;

use std::fmt;

use rro_core::Difficulty;

pub use signal::StemMono;
use signal::{attaques_du_spectre, attaques_mel, niveaux, PAS, SR};

/// Les BPM qu'on peut imposer.
const BPM_MIN: f64 = 20.0;
const BPM_MAX: f64 = 400.0;
/// Au-delà de cet écart efficace à un tempo constant, en fraction de temps, le tempo est instable.
const ECART_MAX: f64 = 0.1;

/// Un Mix dont aucun Chart ne peut être généré.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErreurAnalyse {
    /// Le Stem red n'a pas assez d'attaques pour y trouver un tempo : le BPM doit être imposé.
    TempoIntrouvable,
    /// Le BPM imposé sort de 20 à 400.
    BpmInvalide,
    /// Pas une mesure entière dans le Mix.
    TropCourt,
    DureesDifferentes,
}

impl fmt::Display for ErreurAnalyse {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::TempoIntrouvable => "aucun tempo trouvé dans le Stem red",
            Self::BpmInvalide => "le BPM doit être compris entre 20 et 400",
            Self::TropCourt => "le Mix dure moins d'une mesure",
            Self::DureesDifferentes => "les trois Stems n'ont pas la même durée",
        })
    }
}

impl std::error::Error for ErreurAnalyse {}

/// Une valeur par Lane.
#[derive(Debug, Clone, Default)]
struct ParLane<T> {
    green: T,
    blue: T,
    red: T,
}

/// Les mesures d'un Mix, à tempo constant.
struct Grille {
    bpm: f64,
    /// La durée d'un temps, en secondes.
    temps: f64,
    /// Le début de chaque mesure entière, en secondes.
    mesures: Vec<f64>,
}

/// Ce que le générateur sait d'un Mix : ses attaques, ses niveaux et sa grille de mesures.
pub struct Analyse {
    /// La durée du Mix, en secondes.
    duree: f64,
    /// Les attaques de chaque Stem, toutes les 128 / 22 050 s ; celles de red sous 150 Hz sont
    /// la grosse caisse.
    attaques: ParLane<Vec<f32>>,
    grosse_caisse: Vec<f32>,
    niveaux: ParLane<Vec<f32>>,
    tempo_instable: bool,
    grille: Grille,
}

impl Analyse {
    /// Analyse les trois Stems d'un Mix. `bpm` impose le tempo, détecté sinon dans red.
    pub fn nouvelle(
        green: &StemMono,
        blue: &StemMono,
        red: &StemMono,
        bpm: Option<f64>,
    ) -> Result<Self, ErreurAnalyse> {
        if green.0.len() != red.0.len() || blue.0.len() != red.0.len() {
            return Err(ErreurAnalyse::DureesDifferentes);
        }
        bpm.map_or(Ok(()), verifier_bpm)?;
        let duree = red.duree();
        let tempo = tempo::detecter(&attaques_mel(red));
        let bpm = bpm
            .or(tempo.as_ref().map(|t| t.bpm))
            .ok_or(ErreurAnalyse::TempoIntrouvable)?;
        let attaques = ParLane {
            green: attaques_du_spectre(green, None),
            blue: attaques_du_spectre(blue, None),
            red: attaques_du_spectre(red, None),
        };
        let grosse_caisse = attaques_du_spectre(red, Some(150.0));
        let grille = Grille::nouvelle(bpm, duree, &attaques.red, &grosse_caisse)?;
        Ok(Self {
            duree,
            attaques,
            grosse_caisse,
            niveaux: ParLane {
                green: niveaux(green),
                blue: niveaux(blue),
                red: niveaux(red),
            },
            tempo_instable: tempo.is_some_and(|t| t.ecart > ECART_MAX),
            grille,
        })
    }

    /// Impose le BPM : seule la grille est refaite. En cas d'erreur, l'ancienne reste.
    pub fn changer_bpm(&mut self, bpm: f64) -> Result<(), ErreurAnalyse> {
        verifier_bpm(bpm)?;
        self.grille = Grille::nouvelle(bpm, self.duree, &self.attaques.red, &self.grosse_caisse)?;
        Ok(())
    }

    /// Le BPM de la grille, détecté ou imposé.
    pub fn bpm(&self) -> f64 {
        self.grille.bpm
    }

    /// Les temps détectés s'écartent d'un tempo constant : les Notes risquent de se décaler de la
    /// musique. Le tempo du Song varie, ou un passage sans batterie a égaré la détection : dans
    /// les deux cas, le BPM est à vérifier. Un BPM imposé n'y change rien.
    pub fn tempo_instable(&self) -> bool {
        self.tempo_instable
    }

    /// Le Chart généré de `difficulte` : le texte de `chart_<difficulté>.json`.
    pub fn chart(&self, difficulte: Difficulty) -> String {
        generation::chart(self, difficulte)
    }

    /// La moyenne d'une enveloppe entre deux instants, en secondes.
    fn moyenne(enveloppe: &[f32], debut: f64, fin: f64) -> f64 {
        let a = trame(debut).min(enveloppe.len() - 1);
        let b = trame(fin).clamp(a + 1, enveloppe.len());
        let v = &enveloppe[a..b];
        v.iter().map(|&x| f64::from(x)).sum::<f64>() / v.len() as f64
    }

    /// Le maximum d'une enveloppe à 30 ms près de l'instant `t`.
    fn pic(enveloppe: &[f32], t: f64) -> f64 {
        const MARGE: usize = (0.03 * SR) as usize / PAS;
        let i = trame(t).min(enveloppe.len() - 1);
        let fin = (i + MARGE + 1).min(enveloppe.len());
        let v = &enveloppe[i.saturating_sub(MARGE)..fin];
        f64::from(v.iter().copied().fold(0.0, f32::max))
    }
}

fn verifier_bpm(bpm: f64) -> Result<(), ErreurAnalyse> {
    if (BPM_MIN..=BPM_MAX).contains(&bpm) {
        Ok(())
    } else {
        Err(ErreurAnalyse::BpmInvalide)
    }
}

/// La première trame à `t` secondes ou après.
fn trame(t: f64) -> usize {
    (t * SR / PAS as f64).ceil().max(0.0) as usize
}

/// L'enveloppe à l'instant `t`, interpolée entre deux trames.
fn interpoler(enveloppe: &[f32], t: f64) -> f64 {
    let x = t * SR / PAS as f64;
    let i = x as usize;
    let Some(&a) = enveloppe.get(i) else {
        return enveloppe.last().map_or(0.0, |&x| f64::from(x));
    };
    let b = enveloppe.get(i + 1).copied().unwrap_or(a);
    f64::from(a) + (x - i as f64) * f64::from(b - a)
}

/// `debut`, `debut + pas`… avant `fin`.
fn suite(debut: f64, fin: f64, pas: f64) -> impl Iterator<Item = f64> {
    let n = ((fin - debut) / pas).ceil().max(0.0) as usize;
    (0..n).map(move |i| debut + i as f64 * pas)
}

/// L'index du plus grand élément, le premier en cas d'égalité.
fn index_du_max(v: impl Iterator<Item = f64>) -> usize {
    let mut max = (0, f64::NEG_INFINITY);
    for (i, x) in v.enumerate() {
        if x > max.1 {
            max = (i, x);
        }
    }
    max.0
}

impl Grille {
    /// La phase est celle qui réunit le plus d'attaques de red, au pas de 2 ms ; la mesure
    /// commence au temps où la grosse caisse frappe le plus.
    fn nouvelle(
        bpm: f64,
        duree: f64,
        red: &[f32],
        grosse_caisse: &[f32],
    ) -> Result<Self, ErreurAnalyse> {
        let temps = 60.0 / bpm;
        let phase = 0.002
            * index_du_max(
                suite(0.0, temps, 0.002)
                    .map(|p| suite(p, duree, temps).map(|t| interpoler(red, t)).sum()),
            ) as f64;
        let instants: Vec<f64> = suite(phase, duree - temps, temps).collect();
        let premier = index_du_max((0..4).map(|k| {
            let instants = instants.iter().skip(k).step_by(4);
            instants.map(|&t| interpoler(grosse_caisse, t)).sum()
        }));
        let mesures: Vec<f64> = instants
            .into_iter()
            .skip(premier)
            .step_by(4)
            .filter(|t| t + 4.0 * temps <= duree)
            .collect();
        if mesures.is_empty() {
            return Err(ErreurAnalyse::TropCourt);
        }
        Ok(Self {
            bpm,
            temps,
            mesures,
        })
    }
}
