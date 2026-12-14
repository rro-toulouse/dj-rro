//! Seam : effet Delay par le trait `Effect` (PRD M5b, #104, CA-6).
//!
//! Grille de test : un temps de 24 000 frames (120 BPM), soit un retard D = 6 000 frames (1/4 de
//! temps). Une impulsion d'amplitude 1 entre à la frame 1 000 : la sortie garde l'impulsion
//! (son d'origine à plein niveau), puis ses échos à D, 2D, 3D… frames, à 0,5, 0,5·fb, 0,5·fb²…
//! avec un feedback fb = 0,9 × paramètre.

use rro_adapters::effects::{bank, Delay};
use rro_core::{Effect, EffectContext, EffectKind, EffectSlot};

const IMPULSION: i64 = 1_000;

fn ctx(param: f32, beat: Option<f64>, position: i64) -> EffectContext {
    EffectContext {
        param,
        beat_frames: beat,
        beat_offset: beat.map(|b| (position as f64).rem_euclid(b)),
        song_position: position,
    }
}

/// Passe une impulsion dans un Delay neuf, de 0 à `frames`, et renvoie le canal gauche.
fn reponse(param: f32, beat: Option<f64>, frames: i64) -> Vec<f32> {
    let mut effet = Delay::new();
    (0..frames)
        .map(|p| {
            let x = if p == IMPULSION { 1.0 } else { 0.0 };
            let [g, d] = effet.process([x, x], &ctx(param, beat, p));
            assert_eq!(g, d);
            g
        })
        .collect()
}

fn proche(a: f32, b: f32) -> bool {
    (a - b).abs() < 1e-6
}

#[test]
fn chaque_echo_arrive_un_quart_de_temps_plus_tard_au_niveau_du_feedback() {
    for (param, fb) in [(0.0, 0.0), (0.5, 0.45), (1.0, 0.9)] {
        let y = reponse(param, Some(24_000.0), 30_000);
        let attendu = |p: i64| match p - IMPULSION {
            0 => 1.0,
            6_000 => 0.5,
            12_000 => 0.5 * fb,
            18_000 => 0.5 * fb * fb,
            24_000 => 0.5 * fb * fb * fb,
            _ => 0.0,
        };
        for (p, &v) in y.iter().enumerate() {
            assert!(
                proche(v, attendu(p as i64)),
                "param {param}, frame {p} : {v} au lieu de {}",
                attendu(p as i64)
            );
        }
    }
}

#[test]
fn un_retard_fractionnaire_se_repartit_sur_deux_frames() {
    // 24 001 frames par temps : D = 6 000,25 frames.
    let y = reponse(0.0, Some(24_001.0), 10_000);
    for (p, &v) in y.iter().enumerate() {
        let attendu = match p as i64 - IMPULSION {
            0 => 1.0,
            6_000 => 0.375,
            6_001 => 0.125,
            _ => 0.0,
        };
        assert!(proche(v, attendu), "frame {p} : {v} au lieu de {attendu}");
    }
}

#[test]
fn sans_beat_grid_le_son_passe_sans_modification() {
    let mut effet = Delay::new();
    for p in 0..30_000 {
        let x = ((p * 7_919) % 1_000) as f32 / 1_000.0 - 0.5;
        assert_eq!(effet.process([x, -x], &ctx(1.0, None, p)), [x, -x]);
    }
}

#[test]
fn reset_vide_la_ligne_de_retard() {
    let mut effet = Delay::new();
    // L'impulsion juste avant `reset`, pour que son écho tombe peu après.
    for p in 0..=8_000 {
        let x = if p == 8_000 { 1.0 } else { 0.0 };
        effet.process([x, x], &ctx(1.0, Some(24_000.0), p));
    }
    effet.reset();
    // Plus aucun écho de l'impulsion.
    for p in 8_001..40_000 {
        let y = effet.process([0.0, 0.0], &ctx(1.0, Some(24_000.0), p));
        assert_eq!(y, [0.0, 0.0], "frame {p}");
    }
}

#[test]
fn la_banque_du_moteur_contient_un_delay_a_chaque_emplacement() {
    let bank = bank();
    for slot in [
        EffectSlot::Green,
        EffectSlot::Blue,
        EffectSlot::Red,
        EffectSlot::All,
    ] {
        assert!(bank.contains(slot, EffectKind::Delay), "{slot:?}");
    }
}
