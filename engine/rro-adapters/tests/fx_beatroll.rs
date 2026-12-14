//! Seam : effet BeatRoll par le trait `Effect` (PRD M5b, #103, CA-5).
//!
//! Grille de test : un temps de 24 000 frames (120 BPM), le premier temps à la frame 1 000 ; les
//! quarts de temps tombent donc sur 1 000 + 6 000·k. Le traitement commence à la frame 1 234 : le
//! point de départ de la boucle est le quart de temps suivant, 7 000.
//!
//! Crans : 1/4 (param < 0,25), 1/8, 1/16, 1/32 (param ≥ 0,75) de temps, soit 6 000, 3 000,
//! 1 500 et 750 frames. Fondu enchaîné de 2 ms (96 frames) à chaque bouclage.

use std::f64::consts::TAU;

use rro_adapters::effects::{bank, BeatRoll, BeatRollConfig};
use rro_core::{Effect, EffectContext, EffectKind, EffectSlot};

const BEAT: f64 = 24_000.0;
const GRILLE: i64 = 1_000;
const DEBUT: i64 = 1_234;
const DEPART: i64 = 7_000;
const FONDU: i64 = 96;

fn ctx(param: f32, position: i64) -> EffectContext {
    EffectContext {
        param,
        beat_frames: Some(BEAT),
        beat_offset: Some(((position - GRILLE) as f64).rem_euclid(BEAT)),
        song_position: position,
    }
}

/// Rampe : chaque frame a une valeur distincte, ce qui révèle d'où vient chaque frame de sortie.
fn rampe(position: i64) -> f32 {
    position as f32 / 100_000.0
}

fn sinus(position: i64) -> f32 {
    (0.5 * (TAU * 440.0 * position as f64 / 48_000.0).sin()) as f32
}

/// Passe `entree` dans `effet` de `debut` à `fin` (exclue), paramètre `param(position)`, et
/// renvoie le canal gauche ; vérifie au passage que les deux canaux restent égaux.
fn traiter(
    effet: &mut BeatRoll,
    entree: impl Fn(i64) -> f32,
    param: impl Fn(i64) -> f32,
    debut: i64,
    fin: i64,
) -> Vec<f32> {
    (debut..fin)
        .map(|p| {
            let x = entree(p);
            let [g, d] = effet.process([x, x], &ctx(param(p), p));
            assert_eq!(g, d);
            g
        })
        .collect()
}

#[test]
fn sans_beat_grid_le_son_passe_sans_modification() {
    let mut effet = BeatRoll::new();
    for p in DEBUT..DEBUT + 30_000 {
        let x = rampe(p);
        let ctx = EffectContext {
            param: 0.9,
            beat_frames: None,
            beat_offset: None,
            song_position: p,
        };
        assert_eq!(effet.process([x, -x], &ctx), [x, -x]);
    }
}

#[test]
fn chaque_cran_repete_sa_boucle_depuis_le_quart_de_temps_suivant() {
    for (param, boucle) in [(0.1, 6_000), (0.3, 3_000), (0.6, 1_500), (0.9, 750)] {
        let mut effet = BeatRoll::new();
        let fin = DEPART + 30_000;
        let sortie = traiter(&mut effet, rampe, |_| param, DEBUT, fin);
        for (p, y) in (DEBUT..fin).zip(sortie) {
            let ecoule = p - DEPART;
            let attendu = if ecoule < boucle {
                // Avant le point de départ, puis pendant le premier passage : le son d'origine.
                rampe(p)
            } else if ecoule % boucle < FONDU {
                continue; // fondu enchaîné au bouclage
            } else {
                rampe(DEPART + ecoule % boucle)
            };
            assert_eq!(y, attendu, "param {param}, position {p}");
        }
    }
}

#[test]
fn un_changement_de_cran_prend_effet_au_bouclage_suivant() {
    let mut effet = BeatRoll::new();
    // 1/4 de temps, puis 1/32 à partir du milieu du deuxième passage.
    let bascule = DEPART + 9_000;
    let param = |p: i64| if p < bascule { 0.1 } else { 0.9 };
    let fin = DEPART + 20_000;
    let sortie = traiter(&mut effet, rampe, param, DEBUT, fin);
    for (p, y) in (DEBUT..fin).zip(sortie) {
        let ecoule = p - DEPART;
        let attendu = if ecoule < 6_000 {
            rampe(p)
        } else if ecoule < 12_000 {
            // Le cran 1/4 continue jusqu'à la fin de son passage.
            if ecoule - 6_000 < FONDU {
                continue;
            }
            rampe(DEPART + ecoule - 6_000)
        } else {
            // Puis 1/32, toujours aligné sur le point de départ.
            if ecoule % 750 < FONDU {
                continue;
            }
            rampe(DEPART + ecoule % 750)
        };
        assert_eq!(y, attendu, "position {p}");
    }
}

fn ecart_max(s: &[f32]) -> f32 {
    s.windows(2)
        .map(|w| (w[1] - w[0]).abs())
        .fold(0.0, f32::max)
}

/// Le dial balaie les crans dans les deux sens, avec des sauts brusques.
fn dial(p: i64) -> f32 {
    let t = (p - DEBUT) as f32 / 48_000.0;
    match t {
        t if t < 1.0 => t,
        t if t < 2.0 => 2.0 - t,
        t if t < 2.5 => 1.0,
        _ => 0.0,
    }
}

#[test]
fn aucun_clic_au_bouclage_ni_au_changement_de_cran() {
    let fin = DEBUT + 3 * 48_000;
    let libre = ecart_max(&(DEBUT..fin).map(sinus).collect::<Vec<_>>());
    let sortie = traiter(&mut BeatRoll::new(), sinus, dial, DEBUT, fin);
    assert!(
        ecart_max(&sortie) <= libre * 1.5,
        "écart {} > {libre} × 1,5",
        ecart_max(&sortie)
    );
    // Témoin : sans fondu, le bouclage saute.
    let sans_fondu = traiter(
        &mut BeatRoll::with_config(BeatRollConfig {
            fade_s: 0.0,
            ..BeatRollConfig::default()
        }),
        sinus,
        dial,
        DEBUT,
        fin,
    );
    assert!(
        ecart_max(&sans_fondu) > libre * 3.0,
        "écart {}",
        ecart_max(&sans_fondu)
    );
}

#[test]
fn reset_oublie_la_boucle() {
    let mut effet = BeatRoll::new();
    traiter(&mut effet, rampe, |_| 0.9, DEBUT, DEPART + 10_000);
    effet.reset();
    // Après `reset`, l'effet se comporte comme un effet neuf, même à une Song Position qui suit.
    let suite = DEPART + 10_000;
    let apres = traiter(&mut effet, sinus, |_| 0.6, suite, suite + 20_000);
    let neuf = traiter(&mut BeatRoll::new(), sinus, |_| 0.6, suite, suite + 20_000);
    assert_eq!(apres, neuf);
}

#[test]
fn un_saut_de_song_position_reprend_le_point_de_depart() {
    let mut effet = BeatRoll::new();
    traiter(&mut effet, rampe, |_| 0.9, DEBUT, DEPART + 10_000);
    // Saut en arrière : jusqu'au quart de temps suivant (13 000), le son d'origine.
    let saut = 12_345;
    let apres = traiter(&mut effet, rampe, |_| 0.9, saut, saut + 3_000);
    for (p, y) in (saut..saut + 3_000).zip(apres) {
        let ecoule = p - 13_000;
        let attendu = if ecoule < 750 {
            rampe(p)
        } else if ecoule % 750 < FONDU {
            continue;
        } else {
            rampe(13_000 + ecoule % 750)
        };
        assert_eq!(y, attendu, "position {p}");
    }
}

#[test]
fn la_banque_du_moteur_contient_un_beatroll_a_chaque_emplacement() {
    let bank = bank();
    for slot in [
        EffectSlot::Green,
        EffectSlot::Blue,
        EffectSlot::Red,
        EffectSlot::All,
    ] {
        assert!(bank.contains(slot, EffectKind::BeatRoll), "{slot:?}");
    }
}
