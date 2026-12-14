//! Seam : rejeu des captures de la vraie platine (PRD M3, CA-6). Chaque capture a été enregistrée
//! par `rro-cli wii-dump --record` pendant le geste décrit dans
//! `engine/tests/hardware/wii/README.md` ; le décodage doit en tirer des états cohérents.

use std::path::PathBuf;
use std::time::Duration;

use rro_adapters::wii::{decode, normalize, parse_capture, CaptureRecord, WiiCalibration};
use rro_core::buttons;

fn capture(nom: &str) -> Vec<CaptureRecord> {
    let chemin = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../tests/hardware/wii")
        .join(nom);
    let texte = std::fs::read_to_string(&chemin)
        .unwrap_or_else(|e| panic!("lecture de {} : {e}", chemin.display()));
    parse_capture(&texte).expect("capture valide")
}

#[test]
fn au_repos_rien_ne_bouge_et_la_cadence_est_d_environ_100_hz() {
    let rapports = capture("repos.jsonl");
    assert!(rapports.len() > 900, "{} rapports en 10 s", rapports.len());
    for r in &rapports {
        let raw = decode(r.ext);
        assert_eq!(raw.crossfader, 8, "crossfader au centre");
        assert_eq!(
            raw.buttons,
            Default::default(),
            "aucun bouton à {} µs",
            r.t_us
        );
        assert_eq!(raw.left_platter, 0);
        assert!(raw.right_platter.abs() <= 1, "bruit de platine au repos");
    }
    let ecarts: Vec<u64> = rapports.windows(2).map(|w| w[1].t_us - w[0].t_us).collect();
    let moyenne = ecarts.iter().sum::<u64>() / ecarts.len() as u64;
    assert!((9_000..=11_000).contains(&moyenne), "Δt moyen {moyenne} µs");
}

#[test]
fn le_crossfader_va_a_gauche_jusqu_a_0_puis_a_droite_jusqu_a_15() {
    let valeurs: Vec<u8> = capture("crossfader.jsonl")
        .iter()
        .map(|r| decode(r.ext).crossfader)
        .collect();
    let zero = valeurs.iter().position(|&v| v == 0).expect("0 atteint");
    let quinze = valeurs.iter().position(|&v| v == 15).expect("15 atteint");
    assert!(zero < quinze, "le geste allait d'abord à gauche");
}

#[test]
fn la_platine_montee_a_droite_tourne_dans_le_sens_du_geste() {
    let somme = |nom| {
        capture(nom)
            .iter()
            .map(|r| {
                let raw = decode(r.ext);
                assert_eq!(raw.left_platter, 0, "seule la platine droite bouge");
                i32::from(raw.right_platter)
            })
            .sum::<i32>()
    };
    assert!(somme("platine-horaire.jsonl") > 1_000);
    assert!(somme("platine-antihoraire.jsonl") < -1_000);
}

#[test]
fn les_boutons_apparaissent_un_par_un_dans_l_ordre_du_geste() {
    let calibration = WiiCalibration::default();
    let mut sequence = Vec::new();
    for r in capture("boutons.jsonl") {
        let bits = normalize(&decode(r.ext), &calibration, Duration::ZERO).buttons;
        if bits != 0 && sequence.last() != Some(&bits) {
            sequence.push(bits);
        }
    }
    assert_eq!(
        sequence,
        vec![
            buttons::GREEN,
            buttons::RED,
            buttons::BLUE,
            buttons::EUPHORIA,
            buttons::PLUS,
            buttons::MINUS
        ]
    );
}

#[test]
fn le_dial_sans_fin_donne_une_position_qui_varie_sur_5_bits() {
    let valeurs: std::collections::BTreeSet<u8> = capture("dial.jsonl")
        .iter()
        .map(|r| decode(r.ext).dial)
        .collect();
    assert!(valeurs.len() >= 10, "{valeurs:?}");
    assert!(valeurs.iter().all(|&v| v <= 31));
}
