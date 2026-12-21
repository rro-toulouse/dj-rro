//! Le traitement du signal du Chart généré : rééchantillonnage, spectres, enveloppes d'attaques et
//! niveaux. Les calculs sont ceux de librosa 0.11, dont dépend `tools/auto-chart.py`.

use std::f64::consts::PI;

use rustfft::num_complex::Complex32;
use rustfft::FftPlanner;

/// La fréquence d'analyse, en Hz.
pub(super) const SR: f64 = 22_050.0;
/// Le pas des enveloppes, en échantillons.
pub(super) const PAS: usize = 128;
/// Celui de l'enveloppe qui sert à trouver le tempo : la valeur par défaut de librosa.
pub(super) const PAS_TEMPO: usize = 512;

/// 22 050 / 48 000, réduit.
const NUM: usize = 147;
const DEN: usize = 320;
/// Demi-largeur du filtre de rééchantillonnage, en échantillons à 48 kHz.
const DEMI_FILTRE: usize = 160;

/// Un Stem en mono à 22 050 Hz : tout ce que l'analyse en lit. L'appelant peut libérer le PCM du
/// Stem dès qu'il l'a, sans garder les trois en mémoire.
pub struct StemMono(pub(super) Vec<f32>);

impl StemMono {
    /// Depuis le PCM stéréo entrelacé à 48 kHz du format natif.
    pub fn depuis_stereo(pcm: &[f32]) -> Self {
        let frames = pcm.len() / 2;
        // Du silence de part et d'autre : le filtre ne sort jamais du tableau.
        let mut entree = vec![0.0f32; DEMI_FILTRE];
        entree.extend(pcm.as_chunks::<2>().0.iter().map(|f| 0.5 * (f[0] + f[1])));
        entree.resize(frames + 2 * DEMI_FILTRE + 1, 0.0);
        let filtres: Vec<Vec<f32>> = (0..NUM).map(filtre).collect();
        let sortie = (0..(frames * NUM).div_ceil(DEN))
            .map(|m| {
                let position = m * DEN;
                let debut = position / NUM + 1;
                produit(
                    &entree[debut..debut + 2 * DEMI_FILTRE],
                    &filtres[position % NUM],
                )
            })
            .collect();
        Self(sortie)
    }

    pub(super) fn duree(&self) -> f64 {
        self.0.len() as f64 / SR
    }
}

/// Produit scalaire, par huit sommes indépendantes que le compilateur vectorise.
fn produit(a: &[f32], b: &[f32]) -> f32 {
    let mut sommes = [0.0f32; 8];
    for (x, y) in a.as_chunks::<8>().0.iter().zip(b.as_chunks::<8>().0) {
        for ((s, x), y) in sommes.iter_mut().zip(x).zip(y) {
            *s += x * y;
        }
    }
    sommes.iter().sum()
}

/// Le passe-bas (sinus cardinal fenêtré par Kaiser, environ 100 dB) décalé de `phase`/147
/// d'échantillon, de gain unité en continu.
fn filtre(phase: usize) -> Vec<f32> {
    const BETA: f64 = 10.06;
    // Entre la fin de la bande passante (0,913 fois la moitié de 22 050 Hz) et cette moitié.
    const COUPURE: f64 = 0.9565 * 11_025.0 / 48_000.0;
    let demi = DEMI_FILTRE as f64;
    let h: Vec<f64> = (0..2 * DEMI_FILTRE)
        .map(|j| {
            let t = j as f64 + 1.0 - demi - phase as f64 / NUM as f64;
            let x = 2.0 * PI * COUPURE * t;
            let sinc = if x.abs() < 1e-12 { 1.0 } else { x.sin() / x };
            sinc * bessel_i0(BETA * (1.0 - (t / demi).powi(2)).max(0.0).sqrt())
        })
        .collect();
    let somme: f64 = h.iter().sum();
    h.iter().map(|x| (x / somme) as f32).collect()
}

/// Fonction de Bessel modifiée d'ordre 0, par sa série.
fn bessel_i0(x: f64) -> f64 {
    let (mut somme, mut terme, mut k) = (1.0, 1.0, 1.0);
    while terme > somme * 1e-12 {
        terme *= (x / (2.0 * k)).powi(2);
        somme += terme;
        k += 1.0;
    }
    somme
}

/// Fenêtre de Hann périodique.
pub(super) fn hann(n: usize) -> Vec<f32> {
    (0..n)
        .map(|i| (0.5 - 0.5 * (2.0 * PI * i as f64 / n as f64).cos()) as f32)
        .collect()
}

/// Nombre de trames d'un signal de `n` échantillons, tous les `pas`.
fn trames(n: usize, pas: usize) -> usize {
    1 + n / pas
}

/// Appelle `f` avec le spectre de puissance (`n_fft / 2 + 1` valeurs) de chaque trame, centrée.
fn spectres(y: &[f32], n_fft: usize, pas: usize, mut f: impl FnMut(&[f32])) {
    let fft = FftPlanner::new().plan_fft_forward(n_fft);
    let fenetre = hann(n_fft);
    let mut z = vec![Complex32::default(); n_fft];
    let mut travail = vec![Complex32::default(); fft.get_inplace_scratch_len()];
    let mut puissances = [vec![0.0f32; n_fft / 2 + 1], vec![0.0f32; n_fft / 2 + 1]];
    let lire = |trame: usize, i: usize| {
        (trame * pas + i)
            .checked_sub(n_fft / 2)
            .and_then(|k| y.get(k))
            .copied()
            .unwrap_or(0.0)
    };
    let n = trames(y.len(), pas);
    // Deux trames réelles par transformée complexe, séparées par symétrie.
    for t in (0..n).step_by(2) {
        for (i, (z, w)) in z.iter_mut().zip(&fenetre).enumerate() {
            *z = Complex32::new(lire(t, i) * w, lire(t + 1, i) * w);
        }
        fft.process_with_scratch(&mut z, &mut travail);
        for k in 0..=n_fft / 2 {
            let a = z[k];
            let b = z[(n_fft - k) % n_fft].conj();
            puissances[0][k] = ((a + b) * 0.5).norm_sqr();
            puissances[1][k] = ((a - b) * 0.5).norm_sqr();
        }
        f(&puissances[0]);
        if t + 1 < n {
            f(&puissances[1]);
        }
    }
}

/// Comment les hausses des bandes d'une trame deviennent une attaque.
#[derive(Clone, Copy)]
enum Agregat {
    Moyenne,
    Mediane,
}

const PUISSANCE_MIN: f32 = 1e-10;

/// L'enveloppe d'attaques : l'agrégat des hausses en dB d'une trame à la suivante, sur les
/// `bandes` que `reduire` tire du spectre ; 80 dB de dynamique sous le maximum du Stem.
fn attaques(
    y: &[f32],
    n_fft: usize,
    pas: usize,
    bandes: usize,
    agregat: Agregat,
    reduire: impl Fn(&[f32], &mut [f32]),
) -> Vec<f32> {
    let mut courante = vec![0.0f32; bandes];
    let mut max = PUISSANCE_MIN;
    // Le maximum d'abord : garder tous les spectres prendrait 200 Mo pour 10 minutes.
    spectres(y, n_fft, pas, |s| {
        reduire(s, &mut courante);
        max = courante.iter().fold(max, |m, &x| m.max(x));
    });
    let plancher = 10.0 * max.log10() - 80.0;

    // librosa décale l'enveloppe d'une trame, plus la moitié d'une fenêtre de 2048, que `n_fft`
    // vaille 2048 ou non.
    let decalage = 2048 / (2 * pas);
    let mut enveloppe = vec![0.0f32; trames(y.len(), pas)];
    let mut precedente: Vec<f32> = Vec::new();
    let mut hausses = vec![0.0f32; bandes];
    let mut trame = 0;
    spectres(y, n_fft, pas, |s| {
        reduire(s, &mut courante);
        for x in &mut courante {
            *x = (10.0 * x.max(PUISSANCE_MIN).log10()).max(plancher);
        }
        if let (false, Some(sortie)) = (precedente.is_empty(), enveloppe.get_mut(trame + decalage))
        {
            for ((h, a), b) in hausses.iter_mut().zip(&courante).zip(&precedente) {
                *h = (a - b).max(0.0);
            }
            *sortie = match agregat {
                Agregat::Moyenne => hausses.iter().sum::<f32>() / bandes as f32,
                Agregat::Mediane => mediane(&mut hausses),
            };
        }
        precedente.clone_from(&courante);
        trame += 1;
    });
    enveloppe
}

/// La médiane de `v`, dont l'ordre change ; `v` n'est pas vide.
pub(super) fn mediane(v: &mut [f32]) -> f32 {
    let m = v.len() / 2;
    let pair = v.len().is_multiple_of(2);
    let (bas, &mut haut, _) = v.select_nth_unstable_by(m, f32::total_cmp);
    if pair {
        let bas = bas.iter().copied().fold(f32::NEG_INFINITY, f32::max);
        0.5 * (bas + haut)
    } else {
        haut
    }
}

/// Les attaques d'un Stem, toutes fréquences ou sous `fmax` Hz.
pub(super) fn attaques_du_spectre(y: &StemMono, fmax: Option<f64>) -> Vec<f32> {
    const N_FFT: usize = 1024;
    let bandes = fmax.map_or(N_FFT / 2 + 1, |f| (f / (SR / N_FFT as f64)) as usize + 1);
    attaques(&y.0, N_FFT, PAS, bandes, Agregat::Moyenne, |s, b| {
        b.copy_from_slice(&s[..b.len()]);
    })
}

/// Les attaques qui servent à trouver le tempo, tous les [`PAS_TEMPO`] : la médiane de 128 bandes
/// mel.
pub(super) fn attaques_mel(y: &StemMono) -> Vec<f32> {
    const N_FFT: usize = 2048;
    let filtres = filtres_mel(128, N_FFT);
    attaques(
        &y.0,
        N_FFT,
        PAS_TEMPO,
        filtres.len(),
        Agregat::Mediane,
        |s, b| {
            for (b, (debut, poids)) in b.iter_mut().zip(&filtres) {
                *b = poids.iter().zip(&s[*debut..]).map(|(p, x)| p * x).sum();
            }
        },
    )
}

/// Les triangles mel de Slaney, de 0 à 11 025 Hz : pour chaque bande, sa première raie et ses poids.
fn filtres_mel(bandes: usize, n_fft: usize) -> Vec<(usize, Vec<f32>)> {
    // Linéaire jusqu'à 1000 Hz (15 mels), logarithmique au-delà.
    let pas_log = 6.4f64.ln() / 27.0;
    let mel_max = 15.0 + (SR / 2.0 / 1000.0).ln() / pas_log;
    let hz: Vec<f64> = (0..bandes + 2)
        .map(|i| mel_max * i as f64 / (bandes + 1) as f64)
        .map(|m| {
            if m < 15.0 {
                m * 200.0 / 3.0
            } else {
                1000.0 * ((m - 15.0) * pas_log).exp()
            }
        })
        .collect();
    let raie = SR / n_fft as f64;
    hz.windows(3)
        .map(|f| {
            let poids = |k: usize| {
                let x = k as f64 * raie;
                let montee = (x - f[0]) / (f[1] - f[0]);
                let descente = (f[2] - x) / (f[2] - f[1]);
                (montee.min(descente).max(0.0) * 2.0 / (f[2] - f[0])) as f32
            };
            let debut = (f[0] / raie) as usize;
            let fin = ((f[2] / raie).ceil() as usize).min(n_fft / 2);
            (debut, (debut..=fin).map(poids).collect())
        })
        .collect()
}

/// Le niveau efficace de chaque trame, sur 2048 échantillons centrés.
pub(super) fn niveaux(y: &StemMono) -> Vec<f32> {
    const FENETRE: usize = 2048;
    let y = &y.0;
    let mut cumul = Vec::with_capacity(y.len() + 1);
    let mut somme = 0.0f64;
    cumul.push(somme);
    for &x in y {
        somme += f64::from(x).powi(2);
        cumul.push(somme);
    }
    (0..trames(y.len(), PAS))
        .map(|t| {
            let debut = (t * PAS).saturating_sub(FENETRE / 2);
            let fin = (t * PAS + FENETRE / 2).min(y.len());
            ((cumul[fin] - cumul[debut]).max(0.0) / FENETRE as f64).sqrt() as f32
        })
        .collect()
}
