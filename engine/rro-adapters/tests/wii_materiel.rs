//! Seam : la vraie Wiimote avec la platine Wii (PRD M3). Ouvre un périphérique : ignoré en CI,
//! à lancer à la main, Wiimote appairée (bouton SYNC) et platine branchée :
//! `cargo nextest run -p rro-adapters --features wii --run-ignored only -E 'binary(wii_materiel)' --no-capture`
#![cfg(feature = "wii")]

use std::time::{Duration, Instant};

use rro_adapters::wii::{HidTransport, WiiCalibration, WiiOptions, WiiTurntableInput};
use rro_core::InputDevice;

#[test]
#[ignore = "ouvre la vraie Wiimote"]
fn la_wiimote_s_initialise_et_envoie_des_rapports() {
    let transport = HidTransport::open().expect("Wiimote visible par hidapi");
    let mut input =
        WiiTurntableInput::open(transport, WiiCalibration::default(), WiiOptions::default())
            .expect("initialisation de la platine");
    let debut = Instant::now();
    let mut rapports = 0;
    while debut.elapsed() < Duration::from_secs(2) {
        while input.try_read().is_some() {
            rapports += 1;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    println!(
        "{rapports} rapports en 2 s ({:.0} Hz), connectée : {}",
        rapports as f64 / 2.0,
        input.is_connected()
    );
    assert!(rapports > 0, "aucun rapport reçu");
}
