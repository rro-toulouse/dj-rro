//! Seam : normalisation d'un rapport de la platine Wii en `TurntableState` (PRD M3, CA-2).

use std::time::Duration;

use rro_adapters::wii::{normalize, RawButtons, RawTurntable, Side, WiiCalibration};
use rro_core::buttons;

const DT: Duration = Duration::from_millis(10);

fn proche(a: f32, b: f32) -> bool {
    (a - b).abs() < 1e-5
}

fn crossfader(valeur: u8, calibration: &WiiCalibration) -> f32 {
    let raw = RawTurntable {
        crossfader: valeur,
        ..RawTurntable::default()
    };
    normalize(&raw, calibration, DT).crossfader
}

#[test]
fn la_calibration_par_defaut_couvre_toute_la_course_cote_droit() {
    let c = WiiCalibration::default();
    assert_eq!(c.side, Side::Right);
    assert_eq!((c.crossfader_min, c.crossfader_max), (0, 15));
    assert!(c.turns_per_tick > 0.0);
}

#[test]
fn le_crossfader_va_de_moins_un_a_plus_un_entre_ses_bornes() {
    let c = WiiCalibration::default();
    assert!(proche(crossfader(0, &c), -1.0), "0 = gauche = Green");
    assert!(proche(crossfader(15, &c), 1.0), "15 = droite = Blue");
    // Milieu de 0..15 : 7,5 n'existe pas ; 7 donne −1/15, 8 donne +1/15.
    assert!(proche(crossfader(7, &c), -1.0 / 15.0));
    assert!(proche(crossfader(8, &c), 1.0 / 15.0));
}

#[test]
fn des_bornes_calibrees_reduisent_la_course_et_bornent_au_dela() {
    let c = WiiCalibration {
        crossfader_min: 1,
        crossfader_max: 14,
        ..WiiCalibration::default()
    };
    assert!(proche(crossfader(1, &c), -1.0));
    assert!(proche(crossfader(14, &c), 1.0));
    assert!(
        proche(crossfader(0, &c), -1.0),
        "en deçà de la borne : borné"
    );
    assert!(
        proche(crossfader(15, &c), 1.0),
        "au-delà de la borne : borné"
    );
}

#[test]
fn le_dial_sans_fin_va_de_zero_a_un() {
    let c = WiiCalibration::default();
    let dial = |valeur| {
        let raw = RawTurntable {
            dial: valeur,
            ..RawTurntable::default()
        };
        normalize(&raw, &c, DT).effects_dial
    };
    // 32 positions sur un tour : chaque cran vaut 1/32, et 31 précède 0 d'un cran (sans fin).
    assert!(proche(dial(0), 0.0));
    assert!(proche(dial(1), 1.0 / 32.0));
    assert!(proche(dial(31), 31.0 / 32.0));
    // Un tour complet, cran par cran (31 → 0 compris), fait avancer de 1 au plus court chemin.
    let mut total = 0.0;
    for k in 0..32u8 {
        let mut d = dial((k + 1) % 32) - dial(k);
        if d < -0.5 {
            d += 1.0;
        }
        total += d;
    }
    assert!(proche(total, 1.0), "un tour = {total}");
}

#[test]
fn la_platter_speed_vaut_ticks_fois_tours_par_tick_divise_par_dt() {
    let c = WiiCalibration {
        turns_per_tick: 1.0 / 64.0,
        ..WiiCalibration::default()
    };
    let vitesse = |ticks| {
        let raw = RawTurntable {
            right_platter: ticks,
            ..RawTurntable::default()
        };
        normalize(&raw, &c, DT).platter_speed
    };
    // 8 ticks × 1/64 tour ÷ 0,01 s = 12,5 tours/s.
    assert!(proche(vitesse(8), 12.5));
    assert!(proche(vitesse(-8), -12.5));
    assert!(proche(vitesse(0), 0.0));
}

#[test]
fn un_dt_nul_donne_une_vitesse_nulle() {
    let raw = RawTurntable {
        right_platter: 10,
        ..RawTurntable::default()
    };
    let etat = normalize(&raw, &WiiCalibration::default(), Duration::ZERO);
    assert_eq!(etat.platter_speed, 0.0);
}

#[test]
fn le_cote_de_montage_choisit_la_platine_et_les_boutons_du_meme_cote() {
    let raw = RawTurntable {
        right_platter: 4,
        left_platter: -4,
        buttons: RawButtons {
            right_green: true,
            left_blue: true,
            euphoria: true,
            plus: true,
            ..RawButtons::default()
        },
        ..RawTurntable::default()
    };
    let droite = normalize(&raw, &WiiCalibration::default(), DT);
    assert!(droite.platter_speed > 0.0);
    assert_eq!(
        droite.buttons,
        buttons::GREEN | buttons::EUPHORIA | buttons::PLUS
    );

    let gauche = normalize(
        &raw,
        &WiiCalibration {
            side: Side::Left,
            ..WiiCalibration::default()
        },
        DT,
    );
    assert!(gauche.platter_speed < 0.0);
    assert_eq!(
        gauche.buttons,
        buttons::BLUE | buttons::EUPHORIA | buttons::PLUS
    );
}

#[test]
fn chaque_bouton_d_un_cote_donne_son_bit_logique() {
    let c = WiiCalibration::default();
    let bits = |b: RawButtons| {
        normalize(
            &RawTurntable {
                buttons: b,
                ..RawTurntable::default()
            },
            &c,
            DT,
        )
        .buttons
    };
    let base = RawButtons::default();
    assert_eq!(
        bits(RawButtons {
            right_green: true,
            ..base
        }),
        buttons::GREEN
    );
    assert_eq!(
        bits(RawButtons {
            right_red: true,
            ..base
        }),
        buttons::RED
    );
    assert_eq!(
        bits(RawButtons {
            right_blue: true,
            ..base
        }),
        buttons::BLUE
    );
    assert_eq!(
        bits(RawButtons {
            minus: true,
            ..base
        }),
        buttons::MINUS
    );
    // Les boutons du côté non monté sont ignorés.
    assert_eq!(
        bits(RawButtons {
            left_red: true,
            ..base
        }),
        0
    );
}
