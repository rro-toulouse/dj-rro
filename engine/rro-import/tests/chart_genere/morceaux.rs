//! Les Mix de référence du Chart généré : trois Stems synthétisés, sans fichier audio dans le repo.
//! Les Charts attendus (`references/<nom>/`) viennent de `tools/auto-chart.py` sur ces Stems ;
//! `ecrire_les_stems` (tests/chart_genere.rs) les écrit en FLAC pour les refaire.

use std::f64::consts::TAU;

pub const SR: usize = 48_000;

/// Ce que joue une Section de 8 mesures.
#[derive(Clone, Copy)]
pub struct Partie {
    pub voix: f64,
    pub melodie: f64,
    pub batterie: f64,
}

pub struct Morceau {
    pub nom: &'static str,
    /// Le tempo de chaque temps, d'après sa position dans le morceau (0 à 1).
    pub bpm: fn(f64) -> f64,
    /// Le silence avant la première mesure, en secondes.
    pub debut: f64,
    pub secondes: usize,
    pub parties: &'static [Partie],
}

const fn p(voix: f64, melodie: f64, batterie: f64) -> Partie {
    Partie {
        voix,
        melodie,
        batterie,
    }
}

/// Voix, refrains, instrumental : toutes les règles du générateur servent.
pub const CHANSON: Morceau = Morceau {
    nom: "chanson",
    bpm: |_| 128.0,
    debut: 0.35,
    secondes: 95,
    parties: &[
        p(0.0, 0.3, 0.5),
        p(0.5, 0.25, 0.6),
        p(0.7, 0.6, 1.0),
        p(0.0, 0.7, 0.8),
        p(0.7, 0.6, 1.0),
        p(0.0, 0.2, 0.4),
    ],
};

/// Un Mix sans voix, au tempo non entier.
pub const INSTRUMENTAL: Morceau = Morceau {
    nom: "instrumental",
    bpm: |_| 93.7,
    debut: 0.12,
    secondes: 62,
    parties: &[p(0.0, 0.3, 0.6), p(0.0, 0.7, 1.0), p(0.0, 0.4, 0.7)],
};

/// La durée minimale d'un Import.
pub const COURT: Morceau = Morceau {
    nom: "court",
    bpm: |_| 110.0,
    debut: 0.2,
    secondes: 30,
    parties: &[p(0.6, 0.3, 0.8), p(0.6, 0.6, 1.0)],
};

/// Un tempo qui passe de 100 à 125 BPM : à signaler au joueur. Sans Chart de référence.
#[allow(dead_code)]
pub const ACCELERE: Morceau = Morceau {
    nom: "accelere",
    bpm: |x| 100.0 + 25.0 * x,
    debut: 0.2,
    secondes: 60,
    parties: &[p(0.5, 0.4, 0.9), p(0.5, 0.4, 0.9), p(0.5, 0.4, 0.9)],
};

pub const REFERENCES: [&Morceau; 3] = [&CHANSON, &INSTRUMENTAL, &COURT];

/// Un bruit blanc reproductible (xorshift).
struct Bruit(u32);

impl Bruit {
    fn suivant(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        f64::from(self.0) / f64::from(u32::MAX) * 2.0 - 1.0
    }
}

/// Ajoute `son(t)` (t en secondes depuis `debut`) pendant `duree` secondes.
fn ajouter(piste: &mut [f64], debut: f64, duree: f64, mut son: impl FnMut(f64) -> f64) {
    let a = (debut * SR as f64).round() as usize;
    let n = (duree * SR as f64) as usize;
    for (i, x) in piste.iter_mut().skip(a).take(n).enumerate() {
        *x += son(i as f64 / SR as f64);
    }
}

fn note(demi_tons: i32) -> f64 {
    220.0 * 2f64.powf(f64::from(demi_tons) / 12.0)
}

impl Morceau {
    /// Les Stems green, blue et red, en stéréo entrelacée à 48 kHz sur 16 bits.
    pub fn stems(&self) -> [Vec<i16>; 3] {
        let n = self.secondes * SR;
        let mut green = vec![0.0; n];
        let mut blue = vec![0.0; n];
        let mut red = vec![0.0; n];
        let mut bruit = Bruit(0x2545_F491);
        let gamme = [0, 3, 7, 10, 12, 7, 5, 3];
        let fin = self.secondes as f64 - 1.5;
        let mut t = self.debut;
        let mut temps = 0usize;
        while t < fin {
            let beat = 60.0 / (self.bpm)(t / self.secondes as f64);
            let mesure = temps / 4;
            let p = self.parties[(mesure / 8).min(self.parties.len() - 1)];
            // Grosse caisse, plus forte au premier temps ; caisse claire aux temps 2 et 4.
            let g = p.batterie * if temps.is_multiple_of(4) { 0.7 } else { 0.4 };
            ajouter(&mut red, t, 0.22, |x| {
                g * (-x * 18.0).exp() * (TAU * (50.0 * x + 4.0 * (1.0 - (-x * 30.0).exp()))).sin()
            });
            if temps % 2 == 1 {
                ajouter(&mut red, t, 0.15, |x| {
                    0.25 * p.batterie * (-x * 30.0).exp() * bruit.suivant()
                });
            }
            for croche in 0..2 {
                let tc = t + croche as f64 * beat / 2.0;
                ajouter(&mut red, tc, 0.05, |x| {
                    0.08 * p.batterie * (-x * 90.0).exp() * bruit.suivant()
                });
                let i = temps * 2 + croche;
                let f = note(gamme[(i * 5 + mesure) % 8]);
                let g = p.melodie * if i.is_multiple_of(3) { 0.35 } else { 0.18 };
                ajouter(&mut blue, tc, beat / 2.0, |x| {
                    g * (-x * 6.0).exp() * ((TAU * f * x).sin() + 0.4 * (TAU * 3.0 * f * x).sin())
                });
            }
            // La voix : une syllabe par temps, sauf au quatrième, avec un vibrato.
            if temps % 4 != 3 && p.voix > 0.0 {
                let f = note(gamme[(temps * 3 + mesure) % 8] + 12);
                let g = p.voix * [0.35, 0.22, 0.3][temps % 4];
                ajouter(&mut green, t, beat * 0.9, |x| {
                    let env = (x * 60.0).min(1.0) * (1.0 - x / (beat * 0.9));
                    let ph = TAU * f * x + 0.15 * (TAU * 5.5 * x).sin();
                    g * env * (ph.sin() + 0.5 * (2.0 * ph).sin() + 0.25 * (3.0 * ph).sin())
                });
            }
            t += beat;
            temps += 1;
        }
        [green, blue, red].map(|v| {
            v.iter()
                .flat_map(|x| {
                    let s = (x * 32767.0).round().clamp(-32768.0, 32767.0) as i16;
                    [s, s]
                })
                .collect()
        })
    }
}
