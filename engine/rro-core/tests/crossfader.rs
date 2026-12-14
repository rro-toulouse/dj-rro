//! Seam : courbe « cut DJ » du Crossfader (PRD M2, CA-1, ADR 0004).

use rro_core::CrossfaderCurve;

/// Courbe par défaut : zone morte 0,05, rampe 0,10.
fn courbe() -> CrossfaderCurve {
    CrossfaderCurve::default()
}

fn proche(a: f32, b: f32) -> bool {
    (a - b).abs() < 1e-6
}

#[test]
fn la_courbe_par_defaut_a_une_zone_morte_de_0_05_et_une_rampe_de_0_10() {
    assert_eq!(
        courbe(),
        CrossfaderCurve {
            dead_zone: 0.05,
            ramp: 0.10
        }
    );
}

#[test]
fn au_centre_et_sur_la_partie_centrale_les_deux_decks_sont_a_0_db() {
    // Les bornes exactes (±0,85, ±0,95) ne sont pas représentables en f32 : on teste l'intérieur.
    for x in [0.0, -0.5, 0.5, -0.8, 0.8, -0.84, 0.84] {
        assert_eq!(courbe().gains(x), (1.0, 1.0), "x = {x}");
    }
}

#[test]
fn le_deck_oppose_est_coupe_exactement_dans_la_zone_morte() {
    // Vers Green (−1) : Blue coupé.
    for x in [-1.0, -0.99, -0.96] {
        assert_eq!(courbe().gains(x), (1.0, 0.0), "x = {x}");
    }
    // Vers Blue (+1) : Green coupé.
    for x in [1.0, 0.99, 0.96] {
        assert_eq!(courbe().gains(x), (0.0, 1.0), "x = {x}");
    }
}

#[test]
fn la_rampe_est_lineaire_entre_le_plein_gain_et_la_zone_morte() {
    // Rampe Blue de −0,85 (gain 1) à −0,95 (gain 0) : milieu à −0,9.
    let (green, blue) = courbe().gains(-0.9);
    assert_eq!(green, 1.0);
    assert!(proche(blue, 0.5), "blue = {blue}");
    let (green, _) = courbe().gains(0.875);
    assert!(proche(green, 0.75), "green = {green}");
}

#[test]
fn la_courbe_est_monotone_et_symetrique() {
    let mut precedent = courbe().gains(-1.0);
    for i in 1..=2000 {
        let x = -1.0 + i as f32 / 1000.0;
        let (green, blue) = courbe().gains(x);
        assert!(green <= precedent.0 + 1e-6, "Green croît en x = {x}");
        assert!(blue >= precedent.1 - 1e-6, "Blue décroît en x = {x}");
        let (g_sym, b_sym) = courbe().gains(-x);
        assert!(
            proche(green, b_sym) && proche(blue, g_sym),
            "asymétrie en x = {x}"
        );
        precedent = (green, blue);
    }
}
