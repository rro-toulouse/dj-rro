//! Seam : format des captures de la platine (une ligne JSON par rapport) et lecture d'un rapport
//! d'extension sur le transport (PRD M3, ticket #57).
#![cfg(feature = "wii")]

use std::collections::VecDeque;
use std::time::Duration;

use rro_adapters::wii::{next_extension, parse_capture, CaptureRecord, WiiError, WiiTransport};

#[test]
fn une_ligne_de_capture_garde_les_octets_lisibles_en_hexadecimal() {
    let ligne = CaptureRecord {
        t_us: 1_234_567,
        ext: [0x00, 0x00, 0x1E, 0x00, 0x36, 0xBC],
    }
    .to_line();
    assert_eq!(ligne, r#"{"t_us":1234567,"ext":"00 00 1E 00 36 BC"}"#);
}

#[test]
fn une_capture_ecrite_puis_relue_redonne_les_memes_rapports() {
    let rapports = vec![
        CaptureRecord {
            t_us: 10,
            ext: [0x00, 0x00, 0x00, 0x00, 0x36, 0xBC],
        },
        CaptureRecord {
            t_us: 10_020,
            ext: [0xC0, 0xC0, 0x81, 0x1F, 0x37, 0x9C],
        },
    ];
    let texte: String = rapports.iter().map(|r| r.to_line() + "\n").collect();
    assert_eq!(parse_capture(&texte).expect("capture valide"), rapports);
}

#[test]
fn les_lignes_vides_sont_ignorees() {
    let texte = "\n{\"t_us\":1,\"ext\":\"00 00 00 00 36 BC\"}\n\n";
    assert_eq!(parse_capture(texte).unwrap().len(), 1);
}

#[test]
fn une_ligne_malformee_est_refusee_avec_son_numero() {
    let texte = "{\"t_us\":1,\"ext\":\"00 00 00 00 36 BC\"}\n{\"t_us\":2,\"ext\":\"00 00 ZZ\"}\n";
    let message = parse_capture(texte).unwrap_err();
    assert!(message.contains("ligne 2"), "{message}");
}

/// Faux transport minimal : rejoue des rapports, enregistre les écritures.
#[derive(Default)]
struct Faux {
    reponses: VecDeque<Vec<u8>>,
    ecritures: Vec<Vec<u8>>,
}

impl WiiTransport for Faux {
    fn write(&mut self, report: &[u8]) -> Result<(), WiiError> {
        self.ecritures.push(report.to_vec());
        Ok(())
    }

    fn read_timeout(&mut self, buf: &mut [u8], _timeout: Duration) -> Result<usize, WiiError> {
        match self.reponses.pop_front() {
            Some(r) => {
                buf[..r.len()].copy_from_slice(&r);
                Ok(r.len())
            }
            None => Ok(0),
        }
    }
}

#[test]
fn next_extension_rend_les_6_octets_d_un_rapport_32() {
    let mut faux = Faux::default();
    faux.reponses
        .push_back(vec![0x32, 0x00, 0x00, 1, 2, 3, 4, 5, 6, 7, 8]);
    assert_eq!(
        next_extension(&mut faux, Duration::from_millis(10)).unwrap(),
        Some([1, 2, 3, 4, 5, 6])
    );
}

#[test]
fn next_extension_relance_le_mode_apres_un_rapport_20_et_rend_none_sans_rapport() {
    let mut faux = Faux::default();
    faux.reponses
        .push_back(vec![0x20, 0x00, 0x00, 0x02, 0x00, 0x00, 0x80]);
    assert_eq!(
        next_extension(&mut faux, Duration::from_millis(10)).unwrap(),
        None
    );
    assert_eq!(faux.ecritures, vec![vec![0x12, 0x04, 0x32]]);
    assert_eq!(
        next_extension(&mut faux, Duration::from_millis(10)).unwrap(),
        None
    );
}

#[test]
fn drain_pending_jette_les_rapports_en_attente_et_les_compte() {
    let mut faux = Faux::default();
    for _ in 0..3 {
        faux.reponses
            .push_back(vec![0x32, 0x00, 0x00, 1, 2, 3, 4, 5, 6, 7, 8]);
    }
    assert_eq!(rro_adapters::wii::drain_pending(&mut faux).unwrap(), 3);
    assert!(faux.reponses.is_empty());
    assert_eq!(rro_adapters::wii::drain_pending(&mut faux).unwrap(), 0);
}
