//! Seam : le `WiiDecoder`, décodeur pur de la platine Wii partagé par le natif et le web (PRD M15,
//! #321). Des octets de rapport et leur horodatage entrent, un Turntable State sort.

use std::path::PathBuf;
use std::time::Duration;

use rro_adapters::wii::calibration::PlatterUnwrap;
use rro_adapters::wii::{
    decode, normalize, parse_capture, CaptureRecord, DialFilter, PlatterSpeedWindow,
    WiiCalibration, WiiDecoder, PLATTER_WINDOW,
};
use rro_adapters::ReportDecoder;
use rro_core::{buttons, TurntableState};

fn capture(nom: &str) -> Vec<CaptureRecord> {
    let chemin = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../tests/hardware/wii")
        .join(nom);
    let texte = std::fs::read_to_string(&chemin)
        .unwrap_or_else(|e| panic!("lecture de {} : {e}", chemin.display()));
    parse_capture(&texte).expect("capture valide")
}

/// Rejoue une capture dans un `WiiDecoder` neuf (platine montée à droite, comme aux captures).
fn etats(nom: &str) -> Vec<TurntableState> {
    let mut decodeur = WiiDecoder::new(WiiCalibration::default());
    capture(nom)
        .iter()
        .map(|r| decodeur.push(&rapport_32(r.ext), r.t_us).expect("un état"))
        .collect()
}

/// Position du dial filtré, en crans (0 à 31).
fn cran(etat: &TurntableState) -> i32 {
    (etat.effects_dial * 32.0).round() as i32
}

/// Écart en crans sur le cercle du dial, dans [0 ; 16].
fn ecart_circulaire(a: i32, b: i32) -> i32 {
    let d = (a - b).rem_euclid(32);
    d.min(32 - d)
}

/// Rapport 0x32 tel que le lit hidapi : identifiant, boutons de la Wiimote (2 octets), puis
/// 8 octets d'extension dont les 6 de la platine.
fn rapport_32(ext: [u8; 6]) -> Vec<u8> {
    let mut r = vec![0x32, 0x00, 0x00];
    r.extend_from_slice(&ext);
    r.extend_from_slice(&[0, 0]);
    r
}

/// Rapport d'état : extension branchée (bit 0x02 de LF).
const RAPPORT_20: [u8; 7] = [0x20, 0x00, 0x00, 0x02, 0x00, 0x00, 0x80];

/// Crossfader à 15 (octet 2 = 0x1E), boutons relâchés (0x36, 0xBC).
const CROSSFADER_A_DROITE: [u8; 6] = [0x00, 0x00, 0x1E, 0x00, 0x36, 0xBC];

/// Rapport de repos (`1F 20 50 80 FE FF`, boutons relâchés) dont la platine droite vaut `ticks`.
fn ext_platine_droite(ticks: i8) -> [u8; 6] {
    let u = (ticks as u8) & 0x3F;
    let mut ext = [0x1F, 0x20, 0x50, 0x80, 0xFE, 0xFF];
    ext[0] = (ext[0] & 0x3F) | (((u >> 3) & 0x03) << 6);
    ext[1] = (ext[1] & 0x3F) | (((u >> 1) & 0x03) << 6);
    ext[2] = (ext[2] & 0x7E) | ((u & 1) << 7) | ((u >> 5) & 1);
    ext
}

#[test]
fn un_rapport_32_donne_un_etat_normalise_horodate_par_t_us() {
    let mut decodeur = WiiDecoder::new(WiiCalibration::default());
    let etat = decodeur
        .push(&rapport_32(CROSSFADER_A_DROITE), 12_345)
        .expect("un état");
    assert_eq!(etat.crossfader, 1.0);
    assert_eq!(etat.buttons, 0);
    assert_eq!(etat.timestamp_us, 12_345);
}

#[test]
fn un_rapport_sans_extension_ne_donne_aucun_etat() {
    let mut decodeur = WiiDecoder::new(WiiCalibration::default());
    assert_eq!(decodeur.push(&RAPPORT_20, 0), None);
    assert_eq!(decodeur.push(&[0x22, 0, 0, 0x16, 0], 0), None);
    assert_eq!(
        decodeur.push(&rapport_32(CROSSFADER_A_DROITE)[..8], 0),
        None
    );
    assert_eq!(decodeur.push(&[], 0), None);
}

#[test]
fn la_vitesse_est_la_somme_des_ticks_de_la_fenetre_de_80_ms_en_tours_par_seconde() {
    let calibration = WiiCalibration::default();
    let mut decodeur = WiiDecoder::new(calibration);
    let vitesses: Vec<f32> = [(0, 4), (10_000, 0), (20_000, 4), (100_000, 0)]
        .iter()
        .map(|&(t_us, ticks)| {
            decodeur
                .push(&rapport_32(ext_platine_droite(ticks)), t_us)
                .unwrap()
                .platter_speed
        })
        .collect();
    let par_tick = calibration.turns_per_tick / 0.080;
    assert_eq!(vitesses[0], 4.0 * par_tick);
    // Un rapport à 0 juste après un pas garde la vitesse de la fenêtre.
    assert_eq!(vitesses[1], 4.0 * par_tick);
    assert_eq!(vitesses[2], 8.0 * par_tick);
    // À 100 ms, les rapports de 0 et 10 ms sont sortis de la fenêtre ; celui de 20 ms aussi.
    assert_eq!(vitesses[3], 0.0);
}

#[test]
fn sans_fenetre_la_vitesse_est_celle_du_rapport() {
    let calibration = WiiCalibration::default();
    let mut decodeur = WiiDecoder::with_platter_window(calibration, Duration::ZERO);
    let premier = decodeur
        .push(&rapport_32(ext_platine_droite(4)), 0)
        .unwrap();
    assert_eq!(premier.platter_speed, 0.0, "pas d'écart connu au premier");
    let second = decodeur
        .push(&rapport_32(ext_platine_droite(4)), 10_000)
        .unwrap();
    assert_eq!(
        second.platter_speed,
        4.0 * calibration.turns_per_tick / 0.010
    );
}

#[test]
fn un_debordement_est_corrige_et_un_rapport_20_remet_la_correction_a_zero() {
    assert_eq!(decode(ext_platine_droite(-30)).right_platter, -30);
    let mut decodeur = WiiDecoder::with_platter_window(WiiCalibration::default(), Duration::ZERO);
    let mut t_us = 0;
    let mut pousser = |rapport: &[u8], decodeur: &mut WiiDecoder| {
        t_us += 10_000;
        decodeur.push(rapport, t_us)
    };
    pousser(&rapport_32(ext_platine_droite(30)), &mut decodeur);
    let deborde = pousser(&rapport_32(ext_platine_droite(-30)), &mut decodeur).unwrap();
    assert!(deborde.platter_speed > 0.0, "−30 après 30 se lit +34");

    assert_eq!(pousser(&RAPPORT_20, &mut decodeur), None);
    let apres = pousser(&rapport_32(ext_platine_droite(-30)), &mut decodeur).unwrap();
    assert!(apres.platter_speed < 0.0, "{} tours/s", apres.platter_speed);
}

#[test]
fn le_debordement_de_la_capture_horaire_donne_une_vitesse_positive() {
    let capture = capture("platine-horaire.jsonl");
    let ticks: Vec<i8> = capture
        .iter()
        .map(|r| decode(r.ext).right_platter)
        .collect();
    // Le −30 isolé de la capture, et un vrai petit recul de la main (−1) peu après.
    let debordement = ticks.iter().position(|&t| t == -30).expect("débordement");
    let recul = debordement
        + 1
        + ticks[debordement + 1..]
            .iter()
            .position(|&t| t < 0)
            .unwrap();
    assert!(ticks[recul] > -8, "recul de {} ticks", ticks[recul]);

    let mut decodeur = WiiDecoder::with_platter_window(WiiCalibration::default(), Duration::ZERO);
    let etats: Vec<TurntableState> = capture
        .iter()
        .map(|r| decodeur.push(&rapport_32(r.ext), r.t_us).unwrap())
        .collect();
    let vitesse = etats[debordement].platter_speed;
    assert!(vitesse > 0.0, "rapport {debordement} : {vitesse} tours/s");
    // Les petits reculs ne sont pas « corrigés » : seul le débordement change de signe.
    let vitesse = etats[recul].platter_speed;
    assert!(vitesse < 0.0, "rapport {recul} : {vitesse} tours/s");
}

#[test]
fn un_rapport_20_vide_la_fenetre() {
    let mut decodeur = WiiDecoder::new(WiiCalibration::default());
    decodeur.push(&rapport_32(ext_platine_droite(4)), 0);
    decodeur.push(&RAPPORT_20, 5_000);
    let etat = decodeur
        .push(&rapport_32(ext_platine_droite(0)), 10_000)
        .unwrap();
    assert_eq!(etat.platter_speed, 0.0);
}

fn filtrer(bruts: &[u8]) -> Vec<u8> {
    let mut filtre = DialFilter::default();
    bruts.iter().map(|&b| filtre.push(b)).collect()
}

#[test]
fn le_dial_efface_un_saut_isole() {
    assert_eq!(filtrer(&[20, 20, 20, 20, 5, 20, 20]), vec![20; 7]);
    assert_eq!(filtrer(&[20, 20, 20, 5, 13, 20, 20]), vec![20; 7]);
}

#[test]
fn le_dial_ignore_l_hesitation_d_un_cran() {
    assert_eq!(filtrer(&[20, 21, 20, 21, 21, 20, 21]), vec![20; 7]);
}

#[test]
fn le_dial_suit_un_vrai_mouvement_sans_sauter_plus_de_2_crans() {
    let sortie = filtrer(&[20, 20, 20, 28, 28, 28, 28, 28, 28, 28]);
    assert_eq!(*sortie.last().unwrap(), 28);
    for paire in sortie.windows(2) {
        let saut = ecart_circulaire(i32::from(paire[1]), i32::from(paire[0]));
        assert!(saut <= 2, "{sortie:?}");
    }
}

#[test]
fn le_dial_passe_de_31_a_0_comme_d_un_cran() {
    let bruts: Vec<u8> = (26..40).map(|c| (c % 32) as u8).collect();
    let sortie = filtrer(&bruts);
    // À un cran par rapport, l'hystérésis avance par pas de 2, de 30 à 0 sans détour, et la
    // médiane retarde de 2 rapports : 7 bruts donnent 4.
    assert_eq!(*sortie.last().unwrap(), 4, "{sortie:?}");
    for paire in sortie.windows(2) {
        let saut = ecart_circulaire(i32::from(paire[1]), i32::from(paire[0]));
        assert!(saut <= 2, "{sortie:?}");
    }
}

/// La chaîne de l'ancienne boucle native (#74, #90), dial non filtré.
fn chaine_m3(nom: &str) -> Vec<TurntableState> {
    let calibration = WiiCalibration::default();
    let mut unwrap = PlatterUnwrap::default();
    let mut fenetre = PlatterSpeedWindow::new(PLATTER_WINDOW);
    let mut precedent: Option<u64> = None;
    capture(nom)
        .iter()
        .map(|r| {
            let dt = precedent.map_or(Duration::ZERO, |p| Duration::from_micros(r.t_us - p));
            precedent = Some(r.t_us);
            let mut raw = decode(r.ext);
            raw.right_platter = unwrap.next(raw.right_platter) as i8;
            let mut etat = normalize(&raw, &calibration, dt);
            etat.timestamp_us = r.t_us as i64;
            etat.platter_speed =
                fenetre.push(r.t_us, i32::from(raw.right_platter)) * calibration.turns_per_tick;
            etat
        })
        .collect()
}

const CAPTURES: [&str; 6] = [
    "repos.jsonl",
    "crossfader.jsonl",
    "platine-horaire.jsonl",
    "platine-antihoraire.jsonl",
    "boutons.jsonl",
    "dial.jsonl",
];

#[test]
fn les_captures_de_m3_donnent_les_memes_etats_qu_avant_hors_dial() {
    for nom in CAPTURES {
        let attendus = chaine_m3(nom);
        let obtenus = etats(nom);
        assert_eq!(obtenus.len(), attendus.len(), "{nom}");
        for (i, (obtenu, attendu)) in obtenus.iter().zip(&attendus).enumerate() {
            let sans_dial = |e: &TurntableState| TurntableState {
                effects_dial: 0.0,
                ..*e
            };
            assert_eq!(sans_dial(obtenu), sans_dial(attendu), "{nom}, rapport {i}");
        }
    }
}

fn webhid(nom: &str) -> Vec<TurntableState> {
    etats(&format!("webhid/{nom}"))
}

#[test]
fn webhid_au_repos_rien_ne_bouge() {
    let etats = webhid("repos.jsonl");
    for etat in &etats {
        assert_eq!(etat.buttons, 0);
        // Crossfader au cran 8 sur 0 à 15 : un peu à droite du centre.
        assert_eq!(etat.crossfader, 8.0 / 15.0 * 2.0 - 1.0);
        assert!(etat.platter_speed.abs() < 0.25, "{}", etat.platter_speed);
        assert_eq!(cran(etat), 27, "dial laissé à 27");
    }
}

#[test]
fn webhid_le_crossfader_va_de_green_a_blue() {
    let positions: Vec<f32> = webhid("crossfader.jsonl")
        .iter()
        .map(|e| e.crossfader)
        .collect();
    let green = positions
        .iter()
        .position(|&p| p == -1.0)
        .expect("−1 atteint");
    let blue = positions
        .iter()
        .position(|&p| p == 1.0)
        .expect("+1 atteint");
    assert!(green < blue, "le geste part de la gauche");
}

#[test]
fn webhid_la_platine_tourne_dans_le_sens_du_geste() {
    for (nom, signe) in [
        ("platine-horaire.jsonl", 1.0f32),
        ("platine-antihoraire.jsonl", -1.0),
    ] {
        let etats = webhid(nom);
        // Au repos et au rebond de l'arrêt, le capteur oscille d'un tick : au plus 4 dans la
        // fenêtre de 80 ms, quand un tour en donne plus de 100.
        let bruit = 4.0 * WiiCalibration::default().turns_per_tick / 0.080;
        for etat in etats.iter().filter(|e| e.platter_speed * signe < 0.0) {
            assert!(
                etat.platter_speed.abs() <= bruit,
                "{nom} : {}",
                etat.platter_speed
            );
        }
        // Tours parcourus : intégrale de la Platter Speed (1/64 tour par tick, sans calibration).
        let tours: f32 = etats
            .windows(2)
            .map(|p| p[1].platter_speed * (p[1].timestamp_us - p[0].timestamp_us) as f32 / 1e6)
            .sum();
        assert!(tours * signe > 10.0, "{nom} : {tours} tours");
    }
}

#[test]
fn webhid_chaque_bouton_apparait_seul() {
    let etats = webhid("boutons.jsonl");
    for bouton in [
        buttons::GREEN,
        buttons::RED,
        buttons::BLUE,
        buttons::EUPHORIA,
        buttons::PLUS,
        buttons::MINUS,
    ] {
        assert!(
            etats.iter().any(|e| e.buttons == bouton),
            "bouton {bouton:#x} jamais vu seul"
        );
    }
}

/// CA-6 de M15.
#[test]
fn webhid_le_dial_filtre_ne_saute_jamais_de_plus_de_2_crans_et_atteint_2_et_31() {
    let crans: Vec<i32> = webhid("dial.jsonl").iter().map(cran).collect();
    for (i, paire) in crans.windows(2).enumerate() {
        let saut = ecart_circulaire(paire[1], paire[0]);
        assert!(saut <= 2, "saut de {saut} crans au rapport {}", i + 1);
    }
    assert!(crans.contains(&2), "2 jamais atteint");
    assert!(crans.contains(&31), "31 jamais atteint");
}
