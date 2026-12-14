//! Seam : transport HID de la Wiimote, initialisation et lecture continue, avec un faux transport
//! qui enregistre les écritures et rejoue des réponses prévues (PRD M3, CA-3, CA-4, CA-5).
#![cfg(feature = "wii")]

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use rro_adapters::wii::{
    initialize, WiiCalibration, WiiError, WiiOptions, WiiTransport, WiiTurntableInput,
};
use rro_core::{channel, CrossfaderConfig, InputDevice, InputPump, RendererConfig, TurntableState};

/// Faux transport : partagé avec le test, qui lit les écritures et ajoute des réponses.
#[derive(Clone, Default)]
struct Faux {
    ecritures: Arc<Mutex<Vec<Vec<u8>>>>,
    reponses: Arc<Mutex<VecDeque<Vec<u8>>>>,
    echec_ecriture: Arc<AtomicBool>,
    /// Rapport renvoyé toutes les 5 ms quand plus rien n'est prévu, comme une Wiimote en mode 0x32.
    flux: Arc<Mutex<Option<Vec<u8>>>>,
}

impl Faux {
    fn repondre(&self, rapport: &[u8]) {
        self.reponses.lock().unwrap().push_back(rapport.to_vec());
    }

    fn emettre_en_continu(&self, rapport: &[u8]) {
        *self.flux.lock().unwrap() = Some(rapport.to_vec());
    }

    fn ecritures(&self) -> Vec<Vec<u8>> {
        self.ecritures.lock().unwrap().clone()
    }
}

impl WiiTransport for Faux {
    fn write(&mut self, report: &[u8]) -> Result<(), WiiError> {
        if self.echec_ecriture.load(Ordering::SeqCst) {
            return Err(WiiError::Io("écriture refusée (test)".into()));
        }
        self.ecritures.lock().unwrap().push(report.to_vec());
        Ok(())
    }

    fn read_timeout(&mut self, buf: &mut [u8], timeout: Duration) -> Result<usize, WiiError> {
        if let Some(rapport) = self.reponses.lock().unwrap().pop_front() {
            buf[..rapport.len()].copy_from_slice(&rapport);
            return Ok(rapport.len());
        }
        std::thread::sleep(timeout.min(Duration::from_millis(5)));
        match self.flux.lock().unwrap().as_deref() {
            Some(rapport) => {
                buf[..rapport.len()].copy_from_slice(rapport);
                Ok(rapport.len())
            }
            None => Ok(0),
        }
    }
}

const ID_PLATINE: [u8; 6] = [0x03, 0x00, 0xA4, 0x20, 0x01, 0x03];

/// Accusé d'écriture de registre : `22 BB BB 16 00` (rapport 0x16, erreur 0).
const ACCUSE: [u8; 5] = [0x22, 0x00, 0x00, 0x16, 0x00];

/// Réponse à la lecture de 6 octets en 0xA400FA : `21 BB BB SE AA AA` puis 16 octets de données ;
/// SE = 0x50 (taille − 1 = 5, erreur 0), AA AA = 0x00FA.
fn reponse_identifiant(id: [u8; 6]) -> Vec<u8> {
    let mut r = vec![0x21, 0x00, 0x00, 0x50, 0x00, 0xFA];
    r.extend_from_slice(&id);
    r.resize(22, 0);
    r
}

/// Écriture d'un octet de registre : `16 04 A4 00 AA 01 DD` complété à 22 octets.
fn ecriture_registre(adresse_basse: u8, valeur: u8) -> Vec<u8> {
    let mut r = vec![0x16, 0x04, 0xA4, 0x00, adresse_basse, 0x01, valeur];
    r.resize(22, 0);
    r
}

/// Délais courts ; vitesse rapport par rapport (sans fenêtre), pour des tests indépendants du
/// temps réel. La fenêtre a ses propres tests (`wii_vitesse.rs` et ci-dessous).
fn options_rapides() -> WiiOptions {
    WiiOptions {
        disconnect_after: Duration::from_millis(50),
        reply_timeout: Duration::from_millis(50),
        platter_window: Duration::ZERO,
    }
}

fn faux_pret(id: [u8; 6]) -> Faux {
    let faux = Faux::default();
    faux.repondre(&ACCUSE);
    faux.repondre(&ACCUSE);
    faux.repondre(&reponse_identifiant(id));
    faux
}

#[test]
fn l_initialisation_envoie_exactement_la_sequence_attendue() {
    let mut faux = faux_pret(ID_PLATINE);
    initialize(&mut faux, &options_rapides()).expect("platine reconnue");
    assert_eq!(
        faux.ecritures(),
        vec![
            vec![0x15, 0x00],
            ecriture_registre(0xF0, 0x55),
            ecriture_registre(0xFB, 0x00),
            vec![0x17, 0x04, 0xA4, 0x00, 0xFA, 0x00, 0x06],
            vec![0x12, 0x04, 0x32],
        ]
    );
}

#[test]
fn une_autre_extension_est_refusee_avec_son_identifiant() {
    let nunchuk = [0x00, 0x00, 0xA4, 0x20, 0x00, 0x00];
    let mut faux = faux_pret(nunchuk);
    let erreur = initialize(&mut faux, &options_rapides()).unwrap_err();
    assert!(matches!(erreur, WiiError::UnknownExtension(id) if id == nunchuk));
    let message = erreur.to_string();
    assert!(message.contains("00 00 A4 20 00 00"), "{message}");
}

#[test]
fn une_absence_de_reponse_donne_un_delai_qui_nomme_l_etape() {
    let mut faux = Faux::default();
    let message = initialize(&mut faux, &options_rapides())
        .unwrap_err()
        .to_string();
    assert!(message.contains("0xA400F0"), "{message}");
}

#[test]
fn une_ecriture_refusee_fait_echouer_la_preuve_de_connexion() {
    let mut faux = Faux::default();
    faux.echec_ecriture.store(true, Ordering::SeqCst);
    let erreur = initialize(&mut faux, &options_rapides()).unwrap_err();
    assert!(matches!(erreur, WiiError::Io(_)), "{erreur}");
}

/// Rapport 0x32 : boutons (2 octets) puis 8 octets d'extension, dont les 6 de la platine.
fn rapport_32(ext: [u8; 6]) -> Vec<u8> {
    let mut r = vec![0x32, 0x00, 0x00];
    r.extend_from_slice(&ext);
    r.extend_from_slice(&[0, 0]);
    r
}

/// Crossfader à 15 (octet 2 = 0x1E), boutons relâchés (0x36, 0xBC).
const CROSSFADER_A_DROITE: [u8; 6] = [0x00, 0x00, 0x1E, 0x00, 0x36, 0xBC];

/// Lit `try_read` jusqu'à obtenir un état, ou 1 s au plus.
fn attendre_etat(input: &mut WiiTurntableInput) -> Option<TurntableState> {
    let debut = Instant::now();
    while debut.elapsed() < Duration::from_secs(1) {
        if let Some(etat) = input.try_read() {
            return Some(etat);
        }
        std::thread::sleep(Duration::from_millis(2));
    }
    None
}

fn ouvrir(faux: &Faux) -> WiiTurntableInput {
    WiiTurntableInput::open(faux.clone(), WiiCalibration::default(), options_rapides())
        .expect("ouverture")
}

#[test]
fn un_rapport_32_est_decode_normalise_et_lu_par_try_read() {
    let faux = faux_pret(ID_PLATINE);
    faux.repondre(&rapport_32(CROSSFADER_A_DROITE));
    let mut input = ouvrir(&faux);
    let etat = attendre_etat(&mut input).expect("un état");
    assert_eq!(etat.crossfader, 1.0);
    assert!(etat.timestamp_us > 0);
}

#[test]
fn un_rapport_d_etat_20_relance_le_mode_de_rapport() {
    let faux = faux_pret(ID_PLATINE);
    // Rapport d'état : extension branchée (bit 0x02 de LF).
    faux.repondre(&[0x20, 0x00, 0x00, 0x02, 0x00, 0x00, 0x80]);
    faux.repondre(&rapport_32(CROSSFADER_A_DROITE));
    let mut input = ouvrir(&faux);
    attendre_etat(&mut input).expect("un état après la relance");
    let modes = faux
        .ecritures()
        .iter()
        .filter(|e| e.as_slice() == [0x12, 0x04, 0x32])
        .count();
    assert_eq!(modes, 2, "mode de rapport initial, puis relancé");
}

#[test]
fn sans_rapport_au_dela_du_delai_l_adapter_passe_a_deconnecte() {
    let faux = faux_pret(ID_PLATINE);
    let mut input = ouvrir(&faux);
    assert!(input.is_connected());
    std::thread::sleep(Duration::from_millis(200));
    assert!(!input.is_connected());
    assert_eq!(input.try_read(), None);
}

#[test]
fn une_ecriture_qui_echoue_apres_l_ouverture_passe_a_deconnecte() {
    let faux = faux_pret(ID_PLATINE);
    let mut input = ouvrir(&faux);
    faux.echec_ecriture.store(true, Ordering::SeqCst);
    // Le rapport 0x20 force une écriture (relance du mode), qui échoue.
    faux.repondre(&[0x20, 0x00, 0x00, 0x02, 0x00, 0x00, 0x80]);
    let debut = Instant::now();
    while input.is_connected() && debut.elapsed() < Duration::from_secs(1) {
        std::thread::sleep(Duration::from_millis(2));
    }
    assert!(!input.is_connected());
    assert_eq!(input.try_read(), None);
}

#[test]
fn branche_sur_l_input_pump_il_pilote_le_crossfader_du_moteur() {
    let faux = faux_pret(ID_PLATINE);
    // La platine émet en continu, comme une vraie Wiimote. Avec un rapport unique, elle se
    // déconnectait (`disconnect_after`, 50 ms) si le thread du test était préempté avant son
    // premier poll, et l'état en attente était perdu.
    faux.emettre_en_continu(&rapport_32(CROSSFADER_A_DROITE));
    let input = ouvrir(&faux);
    let (mut controller, mut renderer) = channel(RendererConfig {
        crossfader: CrossfaderConfig {
            override_smoothing_s: 0.0,
            ..CrossfaderConfig::default()
        },
        ..RendererConfig::default()
    });
    let mut pompe = InputPump::new(vec![Box::new(input)]);

    let debut = Instant::now();
    while debut.elapsed() < Duration::from_secs(1) {
        pompe.poll(&mut controller);
        renderer.render(&mut [0.0; 2]);
        if controller.snapshot().crossfader_position == 1.0 {
            return;
        }
        std::thread::sleep(Duration::from_millis(2));
    }
    panic!("le crossfader de la platine n'a pas atteint le moteur");
}

// --- Débordement de la platine en jeu (PRD M4, #72, CA-10) ---------------------------------------

/// Lit les états jusqu'à en avoir `n`, ou 2 s au plus.
fn lire_etats(input: &mut WiiTurntableInput, n: usize) -> Vec<TurntableState> {
    let mut etats = Vec::new();
    let debut = Instant::now();
    while etats.len() < n && debut.elapsed() < Duration::from_secs(2) {
        match input.try_read() {
            Some(etat) => etats.push(etat),
            None => std::thread::sleep(Duration::from_millis(1)),
        }
    }
    etats
}

/// Rapport de repos (`1F 20 50 80 FE FF`, boutons relâchés) dont la platine droite vaut `ticks`.
fn ext_platine_droite(ticks: i8) -> [u8; 6] {
    let u = (ticks as u8) & 0x3F;
    let mut ext = [0x1F, 0x20, 0x50, 0x80, 0xFE, 0xFF];
    ext[0] = (ext[0] & 0x3F) | (((u >> 3) & 0x03) << 6);
    ext[1] = (ext[1] & 0x3F) | (((u >> 1) & 0x03) << 6);
    ext[2] = (ext[2] & 0x7E) | ((u & 1) << 7) | ((u >> 5) & 1);
    ext
}

// La correction des débordements et sa remise à zéro sur un rapport 0x20 sont testées sur le
// `WiiDecoder` (`wii_decodeur.rs`), avec des horodatages maîtrisés.

#[test]
fn avec_une_fenetre_un_rapport_a_zero_apres_un_pas_garde_une_vitesse() {
    let faux = faux_pret(ID_PLATINE);
    for ticks in [4, 0, 0] {
        faux.repondre(&rapport_32(ext_platine_droite(ticks)));
    }
    let options = WiiOptions {
        platter_window: Duration::from_millis(500),
        ..options_rapides()
    };
    let mut input = WiiTurntableInput::open(faux.clone(), WiiCalibration::default(), options)
        .expect("ouverture");
    let etats = lire_etats(&mut input, 3);
    assert_eq!(etats.len(), 3);
    // Les trois rapports arrivent en quelques ms, bien dans la fenêtre de 500 ms : le pas de
    // 4 ticks y reste, la vitesse aussi (rapport par rapport, les deux derniers vaudraient 0).
    for (i, etat) in etats.iter().enumerate() {
        assert!(
            etat.platter_speed > 0.0,
            "état {i} : {} tours/s",
            etat.platter_speed
        );
    }
    assert_eq!(etats[1].platter_speed, etats[2].platter_speed);
}
