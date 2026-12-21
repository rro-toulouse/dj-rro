//! La détection du tempo du Chart généré : `librosa.beat.beat_track` (Ellis, 2007), puis un
//! ajustement linéaire des temps trouvés.

use std::sync::Arc;

use rustfft::num_complex::Complex32;
use rustfft::{Fft, FftPlanner};

use super::signal::{hann, mediane, PAS_TEMPO, SR};

/// Le tempo d'un Song.
pub(super) struct Tempo {
    pub bpm: f64,
    /// Écart efficace des temps détectés à un tempo constant, en fraction de temps.
    pub ecart: f64,
}

/// Trames par seconde.
const TRAMES: f64 = SR / PAS_TEMPO as f64;
/// L'attachement au tempo estimé, quand le suivi cherche le temps suivant.
const RIGUEUR: f64 = 400.0;

/// Le tempo constant le plus proche des temps détectés dans l'enveloppe `attaques`, `None` sans
/// au moins trois temps.
pub(super) fn detecter(attaques: &[f32]) -> Option<Tempo> {
    if attaques.iter().all(|&x| x == 0.0) {
        return None;
    }
    let temps = suivre(attaques, periode(attaques)?);
    if temps.len() < 3 {
        return None;
    }
    // Ajustement linéaire : temps[k] = origine + k × durée.
    let n = temps.len() as f64;
    let moyenne_k = (n - 1.0) / 2.0;
    let moyenne_t = temps.iter().map(|&t| t as f64).sum::<f64>() / n;
    let (mut haut, mut bas) = (0.0, 0.0);
    for (k, &t) in temps.iter().enumerate() {
        let k = k as f64 - moyenne_k;
        haut += k * (t as f64 - moyenne_t);
        bas += k * k;
    }
    let duree = haut / bas;
    let carres = temps
        .iter()
        .enumerate()
        .map(|(k, &t)| (t as f64 - moyenne_t - duree * (k as f64 - moyenne_k)).powi(2));
    let ecart = (carres.sum::<f64>() / n).sqrt() / duree;
    let bpm = (60.0 * TRAMES / duree * 100.0).round() / 100.0;
    Some(Tempo { bpm, ecart })
}

/// La durée d'un temps, en trames : le maximum de l'autocorrélation moyenne sur 8 s, pondérée
/// autour de 120 BPM.
fn periode(attaques: &[f32]) -> Option<usize> {
    let largeur = (8.0 * SR) as usize / PAS_TEMPO;
    let moyenne = autocorrelation_moyenne(attaques, largeur);
    let mut meilleur = None;
    let mut max = f64::NEG_INFINITY;
    for (k, &a) in moyenne.iter().enumerate().skip(1) {
        let bpm = 60.0 * TRAMES / k as f64;
        if bpm >= 320.0 {
            continue;
        }
        let score = (1e6 * a.max(0.0)).ln_1p() - 0.5 * (bpm / 120.0).log2().powi(2);
        if score > max {
            max = score;
            meilleur = Some(k);
        }
    }
    meilleur
}

/// L'autocorrélation de `largeur` trames centrée sur chaque trame, ramenée à un maximum de 1,
/// puis moyennée.
fn autocorrelation_moyenne(attaques: &[f32], largeur: usize) -> Vec<f64> {
    let demi = largeur / 2;
    // Les bords descendent en ligne droite jusqu'à 0.
    let rampe = |bord: f32| (0..demi).map(move |i| bord * i as f32 / demi as f32);
    let mut x: Vec<f32> = rampe(attaques[0]).collect();
    x.extend_from_slice(attaques);
    x.extend(rampe(attaques[attaques.len() - 1]).rev());

    let fenetre = hann(largeur);
    let taille = (2 * largeur).next_power_of_two();
    let mut planner = FftPlanner::new();
    let aller: Arc<dyn Fft<f32>> = planner.plan_fft_forward(taille);
    let retour = planner.plan_fft_inverse(taille);
    let mut travail = vec![
        Complex32::default();
        aller
            .get_inplace_scratch_len()
            .max(retour.get_inplace_scratch_len())
    ];
    let mut z = vec![Complex32::default(); taille];
    let mut spectre = z.clone();
    let mut somme = vec![0.0f64; largeur];
    // Deux trames à la fois : leurs spectres se séparent par symétrie, et leurs autocorrélations,
    // réelles, reviennent dans les parties réelle et imaginaire. Chacune est d'abord ramenée à une
    // énergie de 1, le maximum de son autocorrélation : sans quoi l'arrondi d'une trame forte
    // couvrirait sa voisine faible. Une trame muette reste à 0.
    let echelle = |t: usize| {
        let Some(trame) = x.get(t..t + largeur) else {
            return 0.0;
        };
        let energie = trame
            .iter()
            .zip(&fenetre)
            .map(|(x, w)| (x * w).powi(2))
            .sum::<f32>();
        if energie > 0.0 {
            energie.sqrt().recip()
        } else {
            0.0
        }
    };
    let n = attaques.len();
    for t in (0..n).step_by(2) {
        let ga = echelle(t);
        let gb = if t + 1 < n { echelle(t + 1) } else { 0.0 };
        z.fill(Complex32::default());
        for i in 0..largeur {
            let b = x.get(t + 1 + i).copied().unwrap_or(0.0);
            z[i] = Complex32::new(x[t + i] * ga, b * gb) * fenetre[i];
        }
        aller.process_with_scratch(&mut z, &mut travail);
        for (k, s) in spectre.iter_mut().enumerate() {
            let a = z[k];
            let b = z[(taille - k) % taille].conj();
            *s = Complex32::new(((a + b) * 0.5).norm_sqr(), ((a - b) * 0.5).norm_sqr());
        }
        retour.process_with_scratch(&mut spectre, &mut travail);
        for (s, z) in somme.iter_mut().zip(&spectre) {
            *s += f64::from(z.re) + f64::from(z.im);
        }
    }
    // La transformée inverse n'est pas normalisée.
    let total = (n * taille) as f64;
    somme.iter().map(|s| s / total).collect()
}

/// Les trames des temps : le chemin qui passe par les attaques les plus fortes en restant proche
/// de `periode` trames par temps.
fn suivre(attaques: &[f32], periode: usize) -> Vec<usize> {
    let score = score_local(attaques, periode);
    let n = score.len();
    let seuil_debut = 0.01 * score.iter().copied().fold(f64::NEG_INFINITY, f64::max);

    // Programmation dynamique : le meilleur temps précédent de chaque trame.
    let p = periode as f64;
    let (pres, loin) = ((p / 2.0).round_ties_even() as usize, 2 * periode);
    let penalites: Vec<f64> = (pres..=loin)
        .map(|d| RIGUEUR * ((d.max(1) as f64).ln() - p.ln()).powi(2))
        .collect();
    let mut cumul = vec![0.0f64; n];
    let mut precedent: Vec<Option<usize>> = vec![None; n];
    let mut premier = true;
    for i in 0..n {
        let mut meilleur = None;
        let mut max = f64::NEG_INFINITY;
        for (d, penalite) in (pres..=loin.min(i)).zip(&penalites) {
            let s = cumul[i - d] - penalite;
            if s > max {
                max = s;
                meilleur = Some(i - d);
            }
        }
        cumul[i] = score[i] + if meilleur.is_some() { max } else { 0.0 };
        if !(premier && score[i] < seuil_debut) {
            precedent[i] = meilleur;
            premier = false;
        }
    }

    // Le dernier temps : le dernier maximum local au-dessus de la moitié de leur médiane.
    let sommet =
        |i: usize| i > 0 && cumul[i] > cumul[i - 1] && (i + 1 == n || cumul[i] >= cumul[i + 1]);
    let sommets: Vec<usize> = (0..n).filter(|&i| sommet(i)).collect();
    let mut hauteurs: Vec<f32> = sommets.iter().map(|&i| cumul[i] as f32).collect();
    let dernier = if hauteurs.is_empty() {
        n - 1
    } else {
        let seuil = 0.5 * f64::from(mediane(&mut hauteurs));
        sommets
            .iter()
            .copied()
            .rfind(|&i| cumul[i] >= seuil)
            .unwrap_or(n - 1)
    };
    let mut temps: Vec<usize> = std::iter::successors(Some(dernier), |&i| precedent[i]).collect();
    temps.reverse();

    // Sans les temps faibles du début et de la fin. Le lissage déborde de deux valeurs après le
    // dernier temps, que librosa compte dans la moyenne.
    let forces: Vec<f64> = temps.iter().map(|&i| score[i]).collect();
    let force = |i: Option<usize>| i.and_then(|i| forces.get(i)).copied().unwrap_or(0.0);
    let carres = (0..forces.len() + 2).map(|i| {
        let lisse = 0.5 * force(i.checked_sub(1)) + force(Some(i)) + 0.5 * force(Some(i + 1));
        lisse.powi(2)
    });
    let seuil = 0.5 * (carres.sum::<f64>() / (forces.len() + 2) as f64).sqrt();
    let debut = score.iter().position(|&s| s > seuil).unwrap_or(n);
    let fin = score.iter().rposition(|&s| s > seuil).unwrap_or(0);
    temps.retain(|t| (debut..=fin).contains(t));
    temps
}

/// L'enveloppe ramenée à un écart-type de 1, lissée sur un temps.
fn score_local(attaques: &[f32], periode: usize) -> Vec<f64> {
    let n = attaques.len();
    let moyenne = attaques.iter().map(|&x| f64::from(x)).sum::<f64>() / n as f64;
    let variance = attaques
        .iter()
        .map(|&x| (f64::from(x) - moyenne).powi(2))
        .sum::<f64>()
        / (n.max(2) - 1) as f64;
    let echelle = 1.0 / (variance.sqrt() + f64::from(f32::MIN_POSITIVE));
    let p = periode as isize;
    let fenetre: Vec<f64> = (-p..=p)
        .map(|i| (-0.5 * (i as f64 * 32.0 / p as f64).powi(2)).exp())
        .collect();
    (0..n)
        .map(|i| {
            let debut = i.saturating_sub(periode);
            let fin = (i + periode + 1).min(n);
            let poids = &fenetre[debut + periode - i..];
            attaques[debut..fin]
                .iter()
                .zip(poids)
                .map(|(&a, w)| f64::from(a) * echelle * w)
                .sum()
        })
        .collect()
}
