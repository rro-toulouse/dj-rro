//! Seam : effet Filter, par le trait `Effect` (PRD M5b, #102, CA-4).
//!
//! Entrée : sinus 100 Hz + 5 kHz (comme le Stem Green du Mix `fx`). Les niveaux sont mesurés par
//! un filtre de Goertzel, indépendant du code testé.

use std::f64::consts::TAU;

use rro_adapters::effects::{bank, Filter};
use rro_core::{Effect, EffectContext, EffectKind, EffectSlot};

const FS: f64 = 48_000.0;

fn deux_sinus(frames: usize) -> Vec<f32> {
    (0..frames)
        .map(|n| {
            let t = n as f64 / FS;
            (0.2 * (TAU * 100.0 * t).sin() + 0.2 * (TAU * 5_000.0 * t).sin()) as f32
        })
        .collect()
}

fn ctx(param: f32, n: usize) -> EffectContext {
    EffectContext {
        param,
        beat_frames: Some(24_000.0),
        beat_offset: Some((n % 24_000) as f64),
        song_position: n as i64,
    }
}

/// Passe `entree` dans le filtre, paramètre `param(n)`, et renvoie le canal gauche.
fn filtrer(filtre: &mut dyn Effect, entree: &[f32], param: impl Fn(usize) -> f32) -> Vec<f32> {
    entree
        .iter()
        .enumerate()
        .map(|(n, &s)| filtre.process([s, s], &ctx(param(n), n))[0])
        .collect()
}

/// Amplitude de la composante à `f` Hz (Goertzel).
fn amplitude(x: &[f32], f: f64) -> f64 {
    let w = TAU * f / FS;
    let c = 2.0 * w.cos();
    let (mut s1, mut s2) = (0.0f64, 0.0f64);
    for &v in x {
        let s0 = f64::from(v) + c * s1 - s2;
        s2 = s1;
        s1 = s0;
    }
    (s1 * s1 + s2 * s2 - c * s1 * s2).max(0.0).sqrt() / x.len() as f64 * 2.0
}

fn db(rapport: f64) -> f64 {
    20.0 * rapport.log10()
}

/// Atténuation en dB à `f`, mesurée sur la seconde moitié (après le régime transitoire).
fn attenuation(entree: &[f32], sortie: &[f32], f: f64) -> f64 {
    let m = entree.len() / 2;
    db(amplitude(&sortie[m..], f) / amplitude(&entree[m..], f))
}

#[test]
fn a_0_5_le_son_ressort_identique() {
    let entree = deux_sinus(9_600);
    let mut filtre = Filter::new();
    filtre.reset();
    assert_eq!(filtrer(&mut filtre, &entree, |_| 0.5), entree);
}

#[test]
fn vers_0_le_passe_bas_attenue_le_5_khz_et_garde_le_100_hz() {
    let entree = deux_sinus(48_000);
    let mut filtre = Filter::new();
    filtre.reset();
    let sortie = filtrer(&mut filtre, &entree, |_| 0.05);
    let aigu = attenuation(&entree, &sortie, 5_000.0);
    let grave = attenuation(&entree, &sortie, 100.0);
    assert!(aigu < -20.0, "5 kHz : {aigu:.1} dB");
    assert!(grave.abs() < 1.0, "100 Hz : {grave:.1} dB");
}

#[test]
fn vers_1_le_passe_haut_attenue_le_100_hz_et_garde_le_5_khz() {
    let entree = deux_sinus(48_000);
    let mut filtre = Filter::new();
    filtre.reset();
    let sortie = filtrer(&mut filtre, &entree, |_| 0.95);
    let grave = attenuation(&entree, &sortie, 100.0);
    let aigu = attenuation(&entree, &sortie, 5_000.0);
    assert!(grave < -20.0, "100 Hz : {grave:.1} dB");
    assert!(aigu.abs() < 1.0, "5 kHz : {aigu:.1} dB");
}

#[test]
fn un_balayage_du_parametre_ne_clique_pas() {
    let ecart_max = |s: &[f32]| {
        s.windows(2)
            .map(|w| (w[1] - w[0]).abs())
            .fold(0.0, f32::max)
    };
    let entree = deux_sinus(48_000);
    let mut filtre = Filter::new();
    filtre.reset();
    // De 0 à 1 en une seconde, en passant par 0,5 ; puis un saut brusque de 1 à 0.
    let sortie = filtrer(&mut filtre, &entree, |n| {
        if n < 24_000 {
            n as f32 / 24_000.0
        } else if n < 36_000 {
            1.0
        } else {
            0.0
        }
    });
    assert!(sortie.iter().all(|s| s.is_finite()));
    let libre = ecart_max(&entree);
    assert!(
        ecart_max(&sortie) <= libre * 1.5,
        "écart {} > {libre} × 1,5",
        ecart_max(&sortie)
    );
}

#[test]
fn reset_vide_l_etat_du_filtre() {
    let entree = deux_sinus(4_800);
    let mut filtre = Filter::new();
    filtre.reset();
    filtrer(&mut filtre, &entree, |_| 0.05);
    filtre.reset();
    let silence = vec![0.0; 256];
    assert!(filtrer(&mut filtre, &silence, |_| 0.05)
        .iter()
        .all(|&s| s == 0.0));
}

#[test]
fn la_banque_place_un_filter_a_chaque_emplacement() {
    let mut banque = bank();
    for slot in [
        EffectSlot::Green,
        EffectSlot::Blue,
        EffectSlot::Red,
        EffectSlot::All,
    ] {
        assert!(banque.contains(slot, EffectKind::Filter), "{slot:?}");
    }
    // Les autres effets arrivent avec #103 et #104.
    let _ = &mut banque;
}
