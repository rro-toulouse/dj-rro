//! Seam : `probe_audio` sur un Stem en Opus (PRD M17, ticket 1 ; ADR 0006 amendé). L'en-tête
//! Ogg/Opus est lu sans dépendance : canaux de l'`OpusHead`, et durée = granule position de la
//! dernière page − pre-skip. Opus décode toujours à 48 kHz.

use std::path::PathBuf;

use rro_adapters::{probe_audio, AudioInfo};
use rro_core::ports::LoadError;

const BOS: u8 = 0x02;
const EOS: u8 = 0x04;

/// Une page Ogg du flux `serial`, avec un seul paquet `paquet` (moins de 255 octets, sauf pour
/// les pages de données, découpées en segments de 255). Le CRC n'est pas calculé : il n'est pas lu.
fn page(drapeaux: u8, granule: i64, serial: u32, sequence: u32, paquet: &[u8]) -> Vec<u8> {
    let mut segments: Vec<u8> = paquet.chunks(255).map(|c| c.len() as u8).collect();
    if paquet.len().is_multiple_of(255) {
        segments.push(0);
    }
    let mut octets = b"OggS".to_vec();
    octets.push(0);
    octets.push(drapeaux);
    octets.extend_from_slice(&granule.to_le_bytes());
    octets.extend_from_slice(&serial.to_le_bytes());
    octets.extend_from_slice(&sequence.to_le_bytes());
    octets.extend_from_slice(&[0; 4]);
    octets.push(segments.len() as u8);
    octets.extend_from_slice(&segments);
    octets.extend_from_slice(paquet);
    octets
}

fn opus_head(canaux: u8, pre_skip: u16) -> Vec<u8> {
    let mut octets = b"OpusHead".to_vec();
    octets.push(1);
    octets.push(canaux);
    octets.extend_from_slice(&pre_skip.to_le_bytes());
    octets.extend_from_slice(&48_000u32.to_le_bytes());
    octets.extend_from_slice(&0i16.to_le_bytes());
    octets.push(0);
    octets
}

/// Un flux Ogg/Opus : `OpusHead`, `OpusTags`, deux pages de données, la dernière au granule
/// `granule_final`.
fn flux(canaux: u8, pre_skip: u16, granule_final: i64) -> Vec<u8> {
    let mut octets = page(BOS, 0, 7, 0, &opus_head(canaux, pre_skip));
    octets.extend(page(0, 0, 7, 1, b"OpusTags\0\0\0\0\0\0\0\0"));
    octets.extend(page(0, granule_final / 2, 7, 2, &[0xFC; 300]));
    octets.extend(page(EOS, granule_final, 7, 3, &[0xFC; 40]));
    octets
}

fn refus(octets: &[u8]) -> String {
    match probe_audio("green.opus", octets) {
        Err(LoadError::InvalidMix(erreur)) => erreur.to_string(),
        autre => panic!("attendu InvalidMix, obtenu {autre:?}"),
    }
}

#[test]
fn la_duree_est_le_granule_final_moins_le_pre_skip() {
    let info = probe_audio("green.opus", &flux(2, 312, 192_312)).unwrap();
    assert_eq!(
        info,
        AudioInfo {
            sample_rate: 48_000,
            channels: 2,
            frames: 192_000,
        }
    );
}

#[test]
fn les_canaux_viennent_de_l_opus_head() {
    assert_eq!(
        probe_audio("red.opus", &flux(1, 312, 10_000))
            .unwrap()
            .channels,
        1
    );
}

#[test]
fn un_fichier_qui_n_est_pas_ogg_est_refuse_en_le_nommant() {
    let message = refus(b"fLaC pas de l'Ogg");
    assert!(message.contains("green.opus"), "{message}");
    assert!(message.contains("Ogg"), "{message}");
}

#[test]
fn un_flux_ogg_sans_opus_head_est_refuse() {
    let mut octets = page(BOS, 0, 7, 0, b"\x01vorbis\0\0\0\0\x02");
    octets.extend(page(EOS, 1_000, 7, 1, &[0; 10]));
    let message = refus(&octets);
    assert!(message.contains("OpusHead"), "{message}");
}

#[test]
fn une_page_tronquee_est_refusee() {
    let octets = flux(2, 312, 192_312);
    let message = refus(&octets[..octets.len() - 10]);
    assert!(message.contains("tronquée"), "{message}");
}

#[test]
fn un_flux_sans_page_de_donnees_est_refuse() {
    let message = refus(&page(BOS | EOS, 0, 7, 0, &opus_head(2, 312)));
    assert!(message.contains("granule"), "{message}");
}

#[test]
fn un_granule_final_plus_petit_que_le_pre_skip_est_refuse() {
    let message = refus(&flux(2, 312, 100));
    assert!(message.contains("pre-skip"), "{message}");
}

#[test]
fn un_second_flux_logique_est_refuse() {
    let mut octets = flux(2, 312, 192_312);
    octets.extend(page(BOS, 0, 8, 0, &opus_head(2, 312)));
    let message = refus(&octets);
    assert!(message.contains("flux"), "{message}");
}

#[test]
fn le_golden_encode_par_ffmpeg_a_la_duree_de_son_flac() {
    let dossier = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/golden/mixes");
    for lane in ["green", "blue", "red"] {
        let opus = std::fs::read(dossier.join(format!("opus/sinus-3-lanes/{lane}.opus"))).unwrap();
        let flac = std::fs::read(dossier.join(format!("sinus-3-lanes/{lane}.flac"))).unwrap();
        assert_eq!(
            probe_audio("x.opus", &opus).unwrap(),
            probe_audio("x.flac", &flac).unwrap(),
            "{lane}"
        );
    }
}
