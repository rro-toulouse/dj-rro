//! Seam : Platter Speed sur fenêtre glissante (PRD M4, #74, constat de la séance d'écoute).
//!
//! Le capteur de la platine avance par pas d'environ 4 ticks : à vitesse lente, la plupart des
//! rapports valent 0. La vitesse d'un rapport isolé retombe donc presque toujours à 0. La
//! fenêtre publie la somme des ticks des `window` dernières µs, divisée par `window`.

use std::path::PathBuf;
use std::time::Duration;

use rro_adapters::wii::{decode, parse_capture, PlatterSpeedWindow};

const FENETRE: Duration = Duration::from_millis(50);

/// Ticks par seconde, à partir d'une suite `(t_us, ticks)`.
fn vitesses(window: &mut PlatterSpeedWindow, rapports: &[(u64, i32)]) -> Vec<f32> {
    rapports
        .iter()
        .map(|&(t, ticks)| window.push(t, ticks))
        .collect()
}

/// Un pas de 4 ticks tous les 4 rapports, à 100 Hz : 100 ticks/s.
fn pas_reguliers(rapports: usize) -> Vec<(u64, i32)> {
    (0..rapports)
        .map(|i| (i as u64 * 10_000, if i % 4 == 0 { 4 } else { 0 }))
        .collect()
}

#[test]
fn des_pas_reguliers_donnent_une_vitesse_qui_ne_retombe_jamais_a_zero() {
    let mut window = PlatterSpeedWindow::new(FENETRE);
    let v = vitesses(&mut window, &pas_reguliers(100));
    // Une fois la fenêtre pleine (50 ms), chaque état contient au moins un pas.
    let pleines = &v[5..];
    assert!(pleines.iter().all(|&s| s > 0.0), "{pleines:?}");
    let moyenne = pleines.iter().sum::<f32>() / pleines.len() as f32;
    assert!((moyenne - 100.0).abs() < 10.0, "moyenne {moyenne} ticks/s");
}

#[test]
fn a_l_arret_la_vitesse_revient_a_zero_apres_la_fenetre() {
    let mut window = PlatterSpeedWindow::new(FENETRE);
    vitesses(&mut window, &[(0, 4), (10_000, 4), (20_000, 4)]);
    // Dernier pas à 20 ms : il sort de la fenêtre à 70 ms.
    assert!(window.push(60_000, 0) > 0.0);
    assert_eq!(window.push(70_000, 0), 0.0);
}

#[test]
fn la_vitesse_vaut_la_somme_des_ticks_de_la_fenetre_divisee_par_sa_duree() {
    let mut window = PlatterSpeedWindow::new(FENETRE);
    // 4 + 5 − 1 = 8 ticks dans les 50 dernières ms : 160 ticks/s.
    let v = vitesses(&mut window, &[(0, 4), (20_000, 5), (40_000, -1)]);
    assert_eq!(v[2], 160.0);
    // Le rapport à 0 sort de la fenêtre à 50 ms : il reste 5 − 1 = 4 ticks.
    assert_eq!(window.push(50_000, 0), 80.0);
}

#[test]
fn une_remise_a_zero_vide_la_fenetre() {
    let mut window = PlatterSpeedWindow::new(FENETRE);
    vitesses(&mut window, &[(0, 4), (10_000, 4)]);
    window.reset();
    assert_eq!(window.push(20_000, 0), 0.0);
}

/// Sur une vraie capture, en rotation (après 0,5 s) : nombre de rapports bruts à 0 et nombre
/// d'états à vitesse nulle sur la fenêtre.
fn zeros_sur_capture(nom: &str) -> (usize, usize, usize) {
    let chemin = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../tests/hardware/wii")
        .join(nom);
    let capture =
        parse_capture(&std::fs::read_to_string(chemin).expect("capture")).expect("capture");
    let rapports: Vec<(u64, i32)> = capture
        .iter()
        .map(|r| (r.t_us, i32::from(decode(r.ext).right_platter)))
        .collect();
    let debut = rapports[0].0 + 500_000;
    let en_rotation: Vec<usize> = (0..rapports.len())
        .filter(|&i| rapports[i].0 >= debut)
        .collect();
    let bruts_nuls = en_rotation.iter().filter(|&&i| rapports[i].1 == 0).count();
    let mut window = PlatterSpeedWindow::new(FENETRE);
    let v = vitesses(&mut window, &rapports);
    let nuls = en_rotation.iter().filter(|&&i| v[i] == 0.0).count();
    (en_rotation.len(), bruts_nuls, nuls)
}

#[test]
fn sur_les_captures_la_fenetre_divise_au_moins_par_deux_les_vitesses_nulles() {
    // Les zéros qui restent sont surtout de vraies pauses de la main (jusqu'à 577 ms sans tick
    // dans la capture horaire) : on exige une réduction, pas une disparition.
    for nom in ["platine-horaire.jsonl", "platine-antihoraire.jsonl"] {
        let (total, bruts_nuls, nuls) = zeros_sur_capture(nom);
        assert!(
            bruts_nuls * 2 > total,
            "{nom} : {bruts_nuls} rapports bruts à 0 sur {total}"
        );
        assert!(
            nuls * 2 <= bruts_nuls,
            "{nom} : {nuls} vitesses nulles pour {bruts_nuls} rapports bruts à 0"
        );
    }
}
