//! Seam : le `Ps3Calibrator`, ce que la calibration guidée mesure des rapports bruts de la platine
//! PS3 (ADR 0018). Les captures sont celles de la vraie platine (`engine/tests/hardware/ps3/`) :
//! 5 tours dans chaque sens.

use rro_adapters::ps3::{Ps3Calibrator, Ps3Measure};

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

fn mesure(nom: &str, dead_zone: u8) -> Ps3Measure {
    let mut calibreur = Ps3Calibrator::default();
    calibreur.start(dead_zone);
    for (t_us, rapport) in capture(nom) {
        calibreur.push(&rapport, t_us);
    }
    calibreur.measure()
}

/// Un rapport synthétique : plateau de droite et Crossfader.
fn rapport(plateau: u8, crossfader: u16) -> [u8; 27] {
    let mut r = [0; 27];
    r[5] = 0x80;
    r[6] = plateau;
    r[19] = 0x98;
    r[21..23].copy_from_slice(&crossfader.to_le_bytes());
    r
}

#[test]
fn au_repos_le_plateau_ne_bouge_pas() {
    let m = mesure("repos.jsonl", 0);
    assert_eq!(m.reports, 1040);
    assert_eq!(m.platter_peak, 0);
    assert_eq!(m.platter_unit_seconds, 0.0);
}

#[test]
fn le_crossfader_donne_ses_positions_extremes() {
    let m = mesure("crossfader.jsonl", 0);
    assert_eq!((m.crossfader_min, m.crossfader_max), (0, 1022));
}

#[test]
fn cinq_tours_donnent_les_unites_cumulees_de_chaque_sens() {
    // Valeurs de docs/hardware/ps3-webhid.md.
    let horaire = mesure("platine-horaire.jsonl", 0).platter_unit_seconds;
    let antihoraire = mesure("platine-antihoraire.jsonl", 0).platter_unit_seconds;
    assert!((horaire - 55.7).abs() < 0.1, "{horaire}");
    assert!((antihoraire + 46.3).abs() < 0.1, "{antihoraire}");
}

#[test]
fn la_vitesse_se_cumule_sur_le_temps_hors_de_la_zone_morte() {
    let mut calibreur = Ps3Calibrator::default();
    calibreur.start(2);
    calibreur.push(&rapport(0x8A, 300), 1_000_000);
    calibreur.push(&rapport(0x8A, 300), 1_050_000);
    calibreur.push(&rapport(0x82, 300), 1_100_000);
    let m = calibreur.measure();
    assert_eq!(m.platter_unit_seconds, 0.5);
    assert_eq!(m.platter_peak, 10);
}

#[test]
fn un_trou_dans_les_rapports_ne_compte_pas_de_tours() {
    let mut calibreur = Ps3Calibrator::default();
    calibreur.start(0);
    calibreur.push(&rapport(0x8A, 300), 0);
    calibreur.push(&rapport(0x8A, 300), 5_000_000);
    assert_eq!(calibreur.measure().platter_unit_seconds, 0.0);
}

#[test]
fn une_platine_eteinte_ou_un_rapport_d_une_autre_taille_ne_mesurent_rien() {
    assert_eq!(mesure("eteinte.jsonl", 0).reports, 0);
    let mut calibreur = Ps3Calibrator::default();
    calibreur.push(&[0x80; 26], 0);
    assert_eq!(calibreur.measure(), Ps3Measure::default());
}

#[test]
fn chaque_etape_repart_de_zero() {
    let mut calibreur = Ps3Calibrator::default();
    calibreur.push(&rapport(0x8A, 300), 0);
    calibreur.push(&rapport(0x8A, 700), 10_000);
    calibreur.start(0);
    assert_eq!(calibreur.measure(), Ps3Measure::default());
    calibreur.push(&rapport(0x8A, 500), 20_000);
    let m = calibreur.measure();
    assert_eq!((m.crossfader_min, m.crossfader_max), (500, 500));
    assert_eq!(m.platter_unit_seconds, 0.0);
}
