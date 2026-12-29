//! Seam : la platine Wii par l'API C de `rro-web` (PRD M15, #321). Le web passe par le même
//! `WiiDecoder` que le natif : sur les captures WebHID, les Turntable States sont identiques
//! (CA-2, partie Rust). La calibration expose les calculs de `rro-cli wii-calibrate`.

use std::path::PathBuf;

use rro_adapters::wii::{
    calibration, decode, parse_capture, CaptureRecord, RawTurntable, Side, WiiCalibration,
    WiiDecoder,
};
use rro_adapters::ReportDecoder;
use rro_web::*;

fn capture(nom: &str) -> Vec<CaptureRecord> {
    let chemin = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../tests/hardware/wii")
        .join(nom);
    parse_capture(&std::fs::read_to_string(chemin).expect("capture")).expect("capture valide")
}

/// Ce que WebHID donne pour un rapport 0x32 : `reportId`, puis `data` sans l'identifiant (2
/// octets de boutons de la Wiimote, puis 8 d'extension).
fn data_32(ext: [u8; 6]) -> Vec<u8> {
    let mut data = vec![0x00, 0x00];
    data.extend_from_slice(&ext);
    data.extend_from_slice(&[0, 0]);
    data
}

/// Écrit un rapport là où le JS l'écrirait : l'identifiant, puis les données.
unsafe fn ecrire(tampon: *mut u8, report_id: u8, data: &[u8]) -> u32 {
    assert!(data.len() < WII_REPORT_CAPACITY as usize);
    unsafe {
        *tampon = report_id;
        std::ptr::copy_nonoverlapping(data.as_ptr(), tampon.add(1), data.len());
    }
    1 + data.len() as u32
}

fn calibration_droite() -> WiiCalibration {
    WiiCalibration {
        side: Side::Right,
        crossfader_min: 1,
        crossfader_max: 14,
        turns_per_tick: 1.0 / 48.0,
        report_rate_hz: None,
    }
}

const CAPTURES_WEBHID: [&str; 6] = [
    "webhid/repos.jsonl",
    "webhid/crossfader.jsonl",
    "webhid/platine-horaire.jsonl",
    "webhid/platine-antihoraire.jsonl",
    "webhid/boutons.jsonl",
    "webhid/dial.jsonl",
];

#[test]
fn sur_les_captures_webhid_le_web_donne_les_etats_du_decodeur_natif() {
    let cal = calibration_droite();
    for nom in CAPTURES_WEBHID {
        let mut natif = WiiDecoder::new(cal);
        unsafe {
            let web = rro_wii_decoder_new(
                WII_SIDE_RIGHT,
                cal.crossfader_min.into(),
                cal.crossfader_max.into(),
                cal.turns_per_tick,
            );
            assert!(!web.is_null());
            for r in capture(nom) {
                let attendu = natif
                    .push(&[[0x32].as_slice(), &data_32(r.ext)].concat(), r.t_us)
                    .expect("un état natif");
                let len = ecrire(rro_wii_decoder_report(web), 0x32, &data_32(r.ext));
                assert_eq!(rro_wii_decoder_push(web, len, r.t_us as f64), 1, "{nom}");
                let etat = *rro_wii_decoder_state(web);
                assert_eq!(
                    etat.platter_speed, attendu.platter_speed,
                    "{nom} à {}",
                    r.t_us
                );
                assert_eq!(etat.buttons, attendu.buttons, "{nom} à {}", r.t_us);
                assert_eq!(etat.crossfader, attendu.crossfader, "{nom} à {}", r.t_us);
                assert_eq!(
                    etat.effects_dial, attendu.effects_dial,
                    "{nom} à {}",
                    r.t_us
                );
                assert_eq!(etat.timestamp_us, r.t_us as f64);
            }
            rro_wii_decoder_free(web);
        }
    }
}

#[test]
fn un_rapport_sans_extension_ne_publie_aucun_etat_et_un_rapport_20_remet_a_zero() {
    unsafe {
        let web = rro_wii_decoder_new(WII_SIDE_RIGHT, 0, 15, 1.0 / 64.0);
        let repos = [0x1F, 0x20, 0x50, 0x80, 0xFE, 0xFF];
        let len = ecrire(rro_wii_decoder_report(web), 0x32, &data_32(repos));
        assert_eq!(rro_wii_decoder_push(web, len, 0.0), 1);
        // Rapport d'état sans identifiant : BB BB LF 00 00 VV.
        let len = ecrire(rro_wii_decoder_report(web), 0x20, &[0, 0, 0x02, 0, 0, 0x80]);
        assert_eq!(rro_wii_decoder_push(web, len, 10_000.0), 0);
        assert_eq!(rro_wii_decoder_push(web, 0, 20_000.0), 0, "rapport vide");
        assert_eq!(
            rro_wii_decoder_push(web, WII_REPORT_CAPACITY + 1, 20_000.0),
            0,
            "longueur hors du tampon"
        );
        rro_wii_decoder_free(web);
    }
}

#[test]
fn un_cote_inconnu_refuse_la_creation() {
    assert!(rro_wii_decoder_new(7, 0, 15, 1.0 / 64.0).is_null());
}

/// Verse une capture dans un calibreur neuf, rapport par rapport comme le ferait WebHID.
unsafe fn calibreur(nom: &str) -> *mut WiiCalibrator {
    unsafe {
        let c = rro_wii_calibrator_new();
        for r in capture(nom) {
            let len = ecrire(rro_wii_calibrator_report(c), 0x32, &data_32(r.ext));
            assert_eq!(rro_wii_calibrator_push(c, len), 1);
        }
        c
    }
}

fn decodes(nom: &str) -> Vec<RawTurntable> {
    capture(nom).iter().map(|r| decode(r.ext)).collect()
}

#[test]
fn le_calibreur_donne_le_cote_qui_tourne() {
    unsafe {
        let c = calibreur("webhid/platine-horaire.jsonl");
        assert_eq!(rro_wii_calibrator_side(c), WII_SIDE_RIGHT as i32);
        rro_wii_calibrator_clear(c);
        assert_eq!(rro_wii_calibrator_side(c), -1, "rien après un effacement");
        rro_wii_calibrator_free(c);

        let c = calibreur("webhid/repos.jsonl");
        assert_eq!(rro_wii_calibrator_side(c), -1, "au repos, aucun côté");
        rro_wii_calibrator_free(c);
    }
}

#[test]
fn le_calibreur_donne_les_bornes_du_crossfader() {
    unsafe {
        let c = calibreur("webhid/crossfader.jsonl");
        assert_eq!(rro_wii_calibrator_crossfader_min(c), 0);
        assert_eq!(rro_wii_calibrator_crossfader_max(c), 15);
        rro_wii_calibrator_free(c);

        let c = calibreur("webhid/repos.jsonl");
        assert_eq!(
            rro_wii_calibrator_crossfader_min(c),
            -1,
            "crossfader immobile"
        );
        assert_eq!(rro_wii_calibrator_crossfader_max(c), -1);
        rro_wii_calibrator_clear(c);
        rro_wii_calibrator_free(c);
    }
}

#[test]
fn le_calibreur_donne_les_tours_par_tick_comme_rro_cli() {
    let nom = "webhid/platine-antihoraire.jsonl";
    let ticks = calibration::platter_ticks(&decodes(nom), Side::Right);
    let attendu = calibration::turns_per_tick(5.0, ticks).unwrap();
    unsafe {
        let c = calibreur(nom);
        assert_eq!(
            rro_wii_calibrator_turns_per_tick(c, WII_SIDE_RIGHT, 5.0),
            attendu
        );
        assert!(rro_wii_calibrator_turns_per_tick(c, WII_SIDE_LEFT, 5.0).is_nan());
        assert!(rro_wii_calibrator_turns_per_tick(c, 7, 5.0).is_nan());
        rro_wii_calibrator_free(c);
    }
}

#[test]
fn le_calibreur_ignore_les_rapports_sans_extension() {
    unsafe {
        let c = rro_wii_calibrator_new();
        let len = ecrire(
            rro_wii_calibrator_report(c),
            0x20,
            &[0, 0, 0x02, 0, 0, 0x80],
        );
        assert_eq!(rro_wii_calibrator_push(c, len), 0);
        assert_eq!(rro_wii_calibrator_side(c), -1);
        rro_wii_calibrator_free(c);
    }
}
