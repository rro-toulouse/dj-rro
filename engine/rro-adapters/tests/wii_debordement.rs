//! Seam : correction des débordements de la platine Wii, rapport par rapport (PRD M4, #72).
//!
//! Au-delà de ±31 ticks par rapport, la valeur sur 6 bits change de signe (+34 se lit −30).
//! Parmi `v`, `v + 64` et `v − 64`, `PlatterUnwrap` garde la plus proche de la valeur précédente.

use rro_adapters::wii::calibration::PlatterUnwrap;

fn corriger(unwrap: &mut PlatterUnwrap, ticks: &[i8]) -> Vec<i32> {
    ticks.iter().map(|&t| unwrap.next(t)).collect()
}

#[test]
fn un_debordement_en_rotation_horaire_rapide_est_corrige() {
    let mut unwrap = PlatterUnwrap::default();
    assert_eq!(corriger(&mut unwrap, &[28, 30, -30, 31]), [28, 30, 34, 31]);
}

#[test]
fn un_debordement_en_rotation_antihoraire_rapide_est_corrige() {
    let mut unwrap = PlatterUnwrap::default();
    assert_eq!(
        corriger(&mut unwrap, &[-28, -31, 30, -30]),
        [-28, -31, -34, -30]
    );
}

#[test]
fn les_petites_valeurs_ne_sont_pas_touchees() {
    let mut unwrap = PlatterUnwrap::default();
    assert_eq!(corriger(&mut unwrap, &[-3, 2, -1, 0, 5]), [-3, 2, -1, 0, 5]);
}

#[test]
fn apres_une_remise_a_zero_la_reference_repart_de_zero() {
    let mut unwrap = PlatterUnwrap::default();
    assert_eq!(corriger(&mut unwrap, &[30, 31]), [30, 31]);
    unwrap.reset();
    // Sans la remise à zéro, −30 serait lu +34 (plus proche de 31).
    assert_eq!(unwrap.next(-30), -30);
}

#[test]
fn un_arret_brusque_apres_un_coup_vif_ne_bloque_pas_la_correction() {
    // Constat de la séance d'écoute de #90 : le capteur sature à −31 pendant un coup vif en
    // arrière, puis un petit rebond (+2) et l'arrêt. Sans borne, +2 était lu −62 et la correction
    // restait bloquée à −64 : la platine semblait tourner à −7 tours/s, immobile.
    let mut unwrap = PlatterUnwrap::default();
    assert_eq!(
        corriger(&mut unwrap, &[-20, -31, -31, -31, 2, 0, 0, 0, 0]),
        [-20, -31, -31, -31, 2, 0, 0, 0, 0]
    );
}

#[test]
fn une_valeur_corrigee_reste_dans_les_vitesses_plausibles() {
    // Au plus 47 ticks par rapport (~5,4 tours/s) : au-delà, la lecture brute est gardée. Cas
    // visé : une lecture positive juste après une saturation en arrière (et l'inverse).
    for (sature, brut) in [
        (-31i8, 2i8),
        (-31, 5),
        (-31, 10),
        (-31, 16),
        (31, -2),
        (31, -10),
    ] {
        let mut unwrap = PlatterUnwrap::default();
        unwrap.next(sature / 2);
        unwrap.next(sature);
        unwrap.next(sature);
        let v = unwrap.next(brut);
        assert!(v.abs() <= 47, "{brut} après {sature} corrigé en {v}");
    }
}
