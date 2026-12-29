//! Seam : le `Ps3Decoder`, décodeur pur de la platine PS3 (ADR 0018). Des octets de rapport et leur
//! horodatage entrent, un Turntable State sort. Les captures viennent de la vraie platine
//! (`engine/tests/hardware/ps3/`).

use rro_adapters::ps3::{Ps3Calibration, Ps3Decoder};
use rro_adapters::ReportDecoder;
use rro_core::{buttons, TurntableState};

/// Une platine allumée, sans contact : Crossfader vers le centre, dial à 408.
fn repos() -> [u8; 27] {
    let mut r = [0; 27];
    r[2] = 0x0F;
    r[3..7].fill(0x80);
    r[19..23].copy_from_slice(&[0x98, 0x01, 0xF8, 0x01]);
    r[24] = 0x02;
    r[26] = 0x02;
    r
}

fn calibration() -> Ps3Calibration {
    Ps3Calibration {
        turns_per_unit_clockwise: 0.125,
        turns_per_unit_anticlockwise: 0.25,
        crossfader_min: 100,
        crossfader_max: 900,
        dead_zone: 1,
    }
}

fn avec_crossfader(position: u16) -> [u8; 27] {
    let mut r = repos();
    r[21..23].copy_from_slice(&position.to_le_bytes());
    r
}

#[test]
fn un_rapport_donne_un_etat_normalise_horodate_par_t_us() {
    let mut decodeur = Ps3Decoder::new(calibration());
    let etat = decodeur.push(&repos(), 12_345).expect("un état");
    assert_eq!(etat.platter_speed, 0.0);
    assert_eq!(etat.buttons, 0);
    assert_eq!(etat.effects_dial, 408.0 / 1024.0);
    assert_eq!(etat.timestamp_us, 12_345);
}

#[test]
fn un_rapport_d_une_autre_taille_ne_donne_aucun_etat() {
    let mut decodeur = Ps3Decoder::new(calibration());
    assert_eq!(decodeur.push(&repos()[..26], 0), None);
    assert_eq!(decodeur.push(&[0; 28], 0), None);
    assert_eq!(decodeur.push(&[], 0), None);
}

#[test]
fn le_crossfader_va_de_green_a_gauche_a_blue_a_droite_entre_ses_bornes() {
    let mut decodeur = Ps3Decoder::new(calibration());
    for (position, attendu) in [(0, -1.0), (100, -1.0), (500, 0.0), (900, 1.0), (1023, 1.0)] {
        let etat = decodeur.push(&avec_crossfader(position), 0).unwrap();
        assert_eq!(etat.crossfader, attendu, "position {position}");
    }
}

#[test]
fn chaque_cote_donne_la_platter_speed_avec_l_echelle_du_sens() {
    let mut decodeur = Ps3Decoder::new(calibration());
    for octet in [5, 6] {
        for (valeur, attendu) in [
            (0x88, 1.0),
            (0x78, -2.0),
            (0x00, -32.0),
            (0x81, 0.0),
            (0x7F, 0.0),
        ] {
            let mut r = repos();
            r[octet] = valeur;
            let etat = decodeur.push(&r, 0).unwrap();
            assert_eq!(etat.platter_speed, attendu, "octet {octet} à {valeur:#x}");
        }
    }
}

#[test]
fn les_boutons_des_deux_cotes_et_du_socle_sont_reunis() {
    let mut decodeur = Ps3Decoder::new(calibration());
    for (octet, valeur, attendu) in [
        (23, 0x01, buttons::GREEN),
        (23, 0x02, buttons::RED),
        (23, 0x04, buttons::BLUE),
        (23, 0x10, buttons::GREEN),
        (23, 0x20, buttons::RED),
        (23, 0x40, buttons::BLUE),
        (0, 0x08, buttons::EUPHORIA),
        (1, 0x02, buttons::PLUS),
        (1, 0x01, buttons::MINUS),
    ] {
        let mut r = repos();
        r[octet] = valeur;
        let etat = decodeur.push(&r, 0).unwrap();
        assert_eq!(etat.buttons, attendu, "octet {octet} à {valeur:#x}");
    }
}

/// Ce que le dongle envoie quand la platine est éteinte : Crossfader et dial à 512 exactement.
fn eteinte() -> [u8; 27] {
    let mut r = repos();
    r[19..23].copy_from_slice(&[0x00, 0x02, 0x00, 0x02]);
    r
}

#[test]
fn sans_platine_allumee_le_dongle_seul_ne_donne_aucun_etat() {
    let mut decodeur = Ps3Decoder::new(calibration());
    assert!(!decodeur.is_on(), "avant tout rapport");
    assert_eq!(decodeur.push(&eteinte(), 0), None);
    assert!(!decodeur.is_on());
    assert!(decodeur.push(&repos(), 10_000).is_some());
    assert!(decodeur.is_on());
}

#[test]
fn une_demi_seconde_d_etat_neutre_eteint_la_platine_et_un_vrai_rapport_la_rallume() {
    let mut decodeur = Ps3Decoder::new(calibration());
    decodeur.push(&repos(), 0);
    assert!(decodeur.push(&eteinte(), 10_000).is_some());
    assert!(decodeur.push(&eteinte(), 509_999).is_some());
    assert!(decodeur.is_on());
    assert_eq!(decodeur.push(&eteinte(), 510_000), None);
    assert!(!decodeur.is_on());
    assert!(decodeur.push(&repos(), 520_000).is_some());
    assert!(decodeur.is_on());
}

#[test]
fn un_rapport_neutre_isole_ne_compte_pas() {
    let mut decodeur = Ps3Decoder::new(calibration());
    for i in 0..100 {
        let rapport = if i % 2 == 0 { repos() } else { eteinte() };
        assert!(decodeur.push(&rapport, i * 10_000).is_some());
    }
    assert!(decodeur.is_on());
}

#[test]
fn avant_l_extinction_le_crossfader_et_le_dial_restent_ou_ils_etaient() {
    let mut decodeur = Ps3Decoder::new(calibration());
    let mut appuye = avec_crossfader(900);
    appuye[23] = 0x01;
    let avant = decodeur.push(&appuye, 0).unwrap();
    let etat = decodeur.push(&eteinte(), 10_000).unwrap();
    assert_eq!(etat.crossfader, 1.0, "pas de saut au centre");
    assert_eq!(etat.effects_dial, avant.effects_dial);
    assert_eq!(etat.buttons, 0, "le bouton est relâché tout de suite");
}

fn capture(nom: &str) -> Vec<(u64, Vec<u8>)> {
    let chemin = format!("{}/../tests/hardware/ps3/{nom}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read_to_string(&chemin)
        .unwrap_or_else(|e| panic!("lecture de {chemin} : {e}"))
        .lines()
        .map(|ligne| {
            let r: serde_json::Value = serde_json::from_str(ligne).expect("ligne valide");
            let octets = r["data"].as_str().expect("data").split(' ');
            (
                r["t_us"].as_u64().expect("t_us"),
                octets.map(|h| u8::from_str_radix(h, 16).unwrap()).collect(),
            )
        })
        .collect()
}

/// Rejoue une capture dans un décodeur neuf : chaque rapport doit donner un état.
fn etats(nom: &str) -> Vec<TurntableState> {
    let mut decodeur = Ps3Decoder::new(Ps3Calibration::default());
    capture(nom)
        .iter()
        .map(|(t_us, r)| {
            let etat = decodeur.push(r, *t_us).expect("un état");
            assert!(decodeur.is_on(), "{nom} à {t_us}");
            etat
        })
        .collect()
}

const ALLUMEES: [&str; 6] = [
    "repos.jsonl",
    "crossfader.jsonl",
    "platine-horaire.jsonl",
    "platine-antihoraire.jsonl",
    "boutons.jsonl",
    "dial.jsonl",
];

#[test]
fn les_captures_d_une_platine_allumee_ne_la_disent_jamais_eteinte() {
    for nom in ALLUMEES {
        assert!(!etats(nom).is_empty(), "{nom}");
    }
}

#[test]
fn la_capture_de_la_platine_eteinte_ne_donne_aucun_etat() {
    let mut decodeur = Ps3Decoder::new(Ps3Calibration::default());
    for (t_us, r) in capture("eteinte.jsonl") {
        assert_eq!(decodeur.push(&r, t_us), None);
    }
    assert!(!decodeur.is_on());
}

/// Écart signé de `a` à `b` sur le cercle du dial, en tours.
fn ecart(a: f32, b: f32) -> f32 {
    (a - b + 0.5).rem_euclid(1.0) - 0.5
}

/// Les positions du dial filtrées, en tours.
fn dial(bruts: &[u16]) -> Vec<f32> {
    let mut decodeur = Ps3Decoder::new(calibration());
    bruts
        .iter()
        .enumerate()
        .map(|(i, brut)| {
            let mut r = repos();
            r[19..21].copy_from_slice(&brut.to_le_bytes());
            let etat = decodeur.push(&r, i as u64 * 10_000).unwrap();
            etat.effects_dial
        })
        .collect()
}

#[test]
fn le_dial_efface_les_sauts_isoles_meme_au_passage_par_zero() {
    assert_eq!(dial(&[408, 408, 408, 90, 408, 408]), [408.0 / 1024.0; 6]);
    // Suite relevée dans `dial.jsonl` vers 3,35 s.
    let sortie = dial(&[998, 1003, 997, 447, 1016, 1005, 486, 0, 4, 5, 0]);
    for paire in sortie.windows(2) {
        assert!(ecart(paire[1], paire[0]).abs() < 0.03, "{sortie:?}");
    }
}

#[test]
fn le_dial_suit_un_mouvement_lent_dans_les_deux_sens() {
    let monte: Vec<u16> = (900..1100).map(|p| p % 1024).collect();
    let sortie = dial(&monte);
    assert!(sortie.windows(2).all(|p| ecart(p[1], p[0]) >= 0.0));
    assert!(
        ecart(sortie[199], 75.0 / 1024.0).abs() < 0.02,
        "{}",
        sortie[199]
    );
    let descend: Vec<u16> = monte.into_iter().rev().collect();
    let sortie = dial(&descend);
    assert!(sortie.windows(2).all(|p| ecart(p[1], p[0]) <= 0.0));
    assert!(
        ecart(sortie[199], 900.0 / 1024.0).abs() < 0.02,
        "{}",
        sortie[199]
    );
}

#[test]
fn au_repos_rien_ne_bouge() {
    let etats = etats("repos.jsonl");
    for etat in &etats {
        assert_eq!(etat.platter_speed, 0.0);
        assert_eq!(etat.buttons, 0);
        assert_eq!(etat.crossfader, 1.0, "Crossfader laissé à droite");
    }
    // Le bruit brut fait 15 positions ; après l'arrivée des 5 premiers rapports, le dial est figé.
    let fige = etats[5].effects_dial;
    assert!(etats[5..].iter().all(|e| e.effects_dial == fige));
}

#[test]
fn la_capture_du_dial_fait_plus_d_un_tour_et_revient_sans_saut() {
    let etats = etats("dial.jsonl");
    let mut parcouru = 0.0f32;
    let mut maximum = 0.0f32;
    for paire in etats.windows(2) {
        let pas = ecart(paire[1].effects_dial, paire[0].effects_dial);
        assert!(
            pas.abs() < 0.08,
            "saut de {pas} tour à {} µs",
            paire[1].timestamp_us
        );
        parcouru += pas;
        maximum = maximum.max(parcouru);
    }
    assert!((1.2..1.4).contains(&maximum), "{maximum} tour");
    assert!(parcouru.abs() < 0.1, "revient à {parcouru} tour du départ");
}

#[test]
fn la_capture_du_crossfader_va_de_green_a_blue() {
    let positions: Vec<f32> = etats("crossfader.jsonl")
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
    assert!(green < blue, "le geste part vers la gauche");
}

#[test]
fn les_captures_du_plateau_font_cinq_tours_dans_le_sens_du_geste() {
    for (nom, signe) in [
        ("platine-horaire.jsonl", 1.0),
        ("platine-antihoraire.jsonl", -1.0),
    ] {
        let tours: f32 = etats(nom)
            .windows(2)
            .map(|p| p[1].platter_speed * (p[1].timestamp_us - p[0].timestamp_us) as f32 / 1e6)
            .sum();
        // Sans calibration, à 15 % près.
        assert!(
            (4.25..5.75).contains(&(tours * signe)),
            "{nom} : {tours} tours"
        );
    }
}

#[test]
fn la_capture_des_boutons_les_donne_un_par_un_dans_l_ordre_du_geste() {
    let mut vus = Vec::new();
    for etat in etats("boutons.jsonl") {
        if etat.buttons != 0 && vus.last() != Some(&etat.buttons) {
            vus.push(etat.buttons);
        }
    }
    // Le bouton rouge de la platine capturée n'envoie rien.
    let attendus = [
        buttons::GREEN,
        buttons::BLUE,
        buttons::EUPHORIA,
        buttons::PLUS,
        buttons::MINUS,
    ];
    assert_eq!(vus, attendus);
}
