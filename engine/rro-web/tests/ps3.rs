//! Seam : la platine PS3 par l'API C de `rro-web` (ADR 0018). Sur les captures WebHID, le web donne
//! les Turntable States du `Ps3Decoder`.

use rro_adapters::ps3::{Ps3Calibration, Ps3Calibrator, Ps3Decoder};
use rro_adapters::ReportDecoder;
use rro_web::*;

/// Les rapports d'une capture : `{"t_us":…,"data":"00 00 …"}` par ligne.
fn capture(nom: &str) -> Vec<(u64, Vec<u8>)> {
    let chemin = format!("{}/../tests/hardware/ps3/{nom}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read_to_string(chemin)
        .expect("capture")
        .lines()
        .map(|ligne| {
            let champs: Vec<&str> = ligne.split('"').collect();
            let t_us = champs[2].trim_matches([':', ',']).parse().expect("t_us");
            let octets = champs[5].split(' ');
            (
                t_us,
                octets.map(|h| u8::from_str_radix(h, 16).unwrap()).collect(),
            )
        })
        .collect()
}

/// Écrit un rapport là où le JS l'écrirait.
unsafe fn pousser(web: *mut Ps3DecoderHandle, rapport: &[u8], t_us: u64) -> u32 {
    unsafe {
        let tampon = rro_ps3_decoder_report(web);
        std::ptr::copy_nonoverlapping(rapport.as_ptr(), tampon, rapport.len());
        rro_ps3_decoder_push(web, rapport.len() as u32, t_us as f64)
    }
}

const CALIBRATION: Ps3Calibration = Ps3Calibration {
    turns_per_unit_clockwise: 0.09,
    turns_per_unit_anticlockwise: 0.11,
    crossfader_min: 20,
    crossfader_max: 1000,
    dead_zone: 1,
};

fn nouveau() -> *mut Ps3DecoderHandle {
    let c = CALIBRATION;
    rro_ps3_decoder_new(
        c.turns_per_unit_clockwise,
        c.turns_per_unit_anticlockwise,
        c.crossfader_min.into(),
        c.crossfader_max.into(),
        c.dead_zone.into(),
    )
}

#[test]
fn sur_les_captures_le_web_donne_les_etats_du_decodeur_natif() {
    for nom in [
        "repos.jsonl",
        "crossfader.jsonl",
        "platine-horaire.jsonl",
        "platine-antihoraire.jsonl",
        "boutons.jsonl",
        "dial.jsonl",
    ] {
        let mut natif = Ps3Decoder::new(CALIBRATION);
        let web = nouveau();
        assert!(!web.is_null());
        for (t_us, r) in capture(nom) {
            let attendu = natif.push(&r, t_us).expect("un état natif");
            unsafe {
                assert_eq!(pousser(web, &r, t_us), 1, "{nom} à {t_us}");
                assert_eq!(rro_ps3_decoder_is_on(web), 1);
                assert_eq!(
                    *rro_ps3_decoder_state(web),
                    TurntableStateMessage::from(&attendu),
                    "{nom} à {t_us}"
                );
            }
        }
        unsafe { rro_ps3_decoder_free(web) };
    }
}

#[test]
fn une_platine_eteinte_ne_publie_aucun_etat() {
    let web = nouveau();
    unsafe {
        for (t_us, r) in capture("eteinte.jsonl") {
            assert_eq!(pousser(web, &r, t_us), 0);
        }
        assert_eq!(rro_ps3_decoder_is_on(web), 0);
        rro_ps3_decoder_free(web);
    }
}

#[test]
fn une_longueur_hors_du_tampon_est_refusee() {
    let web = nouveau();
    unsafe {
        assert_eq!(rro_ps3_decoder_push(web, 0, 0.0), 0);
        assert_eq!(rro_ps3_decoder_push(web, PS3_REPORT_CAPACITY + 1, 0.0), 0);
        rro_ps3_decoder_free(web);
    }
}

#[test]
fn une_calibration_impossible_refuse_la_creation() {
    assert!(rro_ps3_decoder_new(0.1, 0.1, 500, 500, 0).is_null());
    assert!(rro_ps3_decoder_new(0.1, 0.1, 0, 1024, 0).is_null());
    assert!(rro_ps3_decoder_new(0.0, 0.1, 0, 1023, 0).is_null());
    assert!(rro_ps3_decoder_new(0.1, f32::NAN, 0, 1023, 0).is_null());
    assert!(rro_ps3_decoder_new(0.1, 0.1, 0, 1023, 256).is_null());
}

#[test]
fn sur_les_captures_le_web_mesure_comme_le_calibreur_natif() {
    let mut natif = Ps3Calibrator::default();
    let web = rro_ps3_calibrator_new();
    // La même instance sert à toutes les étapes.
    for nom in [
        "crossfader.jsonl",
        "platine-antihoraire.jsonl",
        "eteinte.jsonl",
    ] {
        natif.start(1);
        unsafe { rro_ps3_calibrator_start(web, 1) };
        for (t_us, r) in capture(nom) {
            natif.push(&r, t_us);
            unsafe {
                std::ptr::copy_nonoverlapping(r.as_ptr(), rro_ps3_calibrator_report(web), r.len());
                rro_ps3_calibrator_push(web, t_us as f64);
            }
        }
        unsafe { assert_eq!(*rro_ps3_calibrator_measure(web), natif.measure(), "{nom}") };
    }
    unsafe { rro_ps3_calibrator_free(web) };
}
