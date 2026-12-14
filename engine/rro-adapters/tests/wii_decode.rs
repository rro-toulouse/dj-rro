//! Seam : décodage des 6 octets d'extension de la platine Wii (PRD M3, CA-1).
//!
//! Les vecteurs sont écrits à la main d'après la table WiiBrew (bit 7 à bit 0) :
//! - octet 0 : RTT<4:3> (b7-6), SX (b5-0) ;
//! - octet 1 : RTT<2:1> (b7-6), SY (b5-0) ;
//! - octet 2 : RTT<0> (b7), ED<4:3> (b6-5), CS<3:0> (b4-1), RTT<5> (b0) ;
//! - octet 3 : ED<2:0> (b7-5), LTT<4:0> (b4-0) ;
//! - octet 4 : LBR (b5), B− (b4), B+ (b2), RBR (b1), LTT<5> (b0) ;
//! - octet 5 : LBB (b7), RBG (b5), Euphoria (b4), LBG (b3), RBB (b2).
//!
//! Les boutons sont actifs à l'état bas (bit à 0 = appuyé) : au repos, les bits de boutons valent 1,
//! soit 0x36 pour l'octet 4 (b5, b4, b2, b1) et 0xBC pour l'octet 5 (b7, b5, b4, b3, b2).

use rro_adapters::wii::{decode, RawButtons};

/// Repos : platines à 0, crossfader à 0, dial à 0, stick à 0, aucun bouton.
const REPOS: [u8; 6] = [0x00, 0x00, 0x00, 0x00, 0x36, 0xBC];

#[test]
fn au_repos_rien_ne_bouge_et_aucun_bouton_n_est_appuye() {
    let raw = decode(REPOS);
    assert_eq!(raw.right_platter, 0);
    assert_eq!(raw.left_platter, 0);
    assert_eq!(raw.crossfader, 0);
    assert_eq!(raw.dial, 0);
    assert_eq!(raw.stick, (0, 0));
    assert_eq!(raw.buttons, RawButtons::default());
}

#[test]
fn la_platine_droite_est_un_entier_signe_de_6_bits_disperse() {
    // +1 = 0b000001 : RTT<0> seul, octet 2 b7.
    assert_eq!(
        decode([0x00, 0x00, 0x80, 0x00, 0x36, 0xBC]).right_platter,
        1
    );
    // +31 = 0b011111 : RTT<4:3> = 11 (0xC0), RTT<2:1> = 11 (0xC0), RTT<0> = 1 (0x80).
    assert_eq!(
        decode([0xC0, 0xC0, 0x80, 0x00, 0x36, 0xBC]).right_platter,
        31
    );
    // −1 = 0b111111 : les mêmes bits, plus RTT<5> (octet 2 b0) → 0x81.
    assert_eq!(
        decode([0xC0, 0xC0, 0x81, 0x00, 0x36, 0xBC]).right_platter,
        -1
    );
    // −32 = 0b100000 : RTT<5> seul.
    assert_eq!(
        decode([0x00, 0x00, 0x01, 0x00, 0x36, 0xBC]).right_platter,
        -32
    );
}

#[test]
fn la_platine_gauche_est_un_entier_signe_de_6_bits() {
    // +1 : LTT<4:0> = 00001 (octet 3).
    assert_eq!(decode([0x00, 0x00, 0x00, 0x01, 0x36, 0xBC]).left_platter, 1);
    // −1 = 0b111111 : octet 3 = 0x1F, LTT<5> = octet 4 b0 → 0x36 | 0x01 = 0x37.
    let raw = decode([0x00, 0x00, 0x00, 0x1F, 0x37, 0xBC]);
    assert_eq!(raw.left_platter, -1);
    // LTT<5> n'est pas un bouton : il ne doit pas en faire apparaître un.
    assert_eq!(raw.buttons, RawButtons::default());
}

#[test]
fn le_crossfader_occupe_les_bits_4_a_1_de_l_octet_2() {
    // 7 = 0b0111 << 1 = 0x0E ; 15 = 0x1E.
    assert_eq!(decode([0x00, 0x00, 0x0E, 0x00, 0x36, 0xBC]).crossfader, 7);
    assert_eq!(decode([0x00, 0x00, 0x1E, 0x00, 0x36, 0xBC]).crossfader, 15);
}

#[test]
fn le_dial_est_reparti_sur_les_octets_2_et_3() {
    // 21 = 0b10101 : ED<4:3> = 10 (octet 2 b6-5 → 0x40), ED<2:0> = 101 (octet 3 b7-5 → 0xA0).
    assert_eq!(decode([0x00, 0x00, 0x40, 0xA0, 0x36, 0xBC]).dial, 21);
    // 31 = 0b11111 : 0x60 et 0xE0.
    assert_eq!(decode([0x00, 0x00, 0x60, 0xE0, 0x36, 0xBC]).dial, 31);
}

#[test]
fn le_stick_occupe_les_bits_5_a_0_des_octets_0_et_1() {
    // SX = 33 (0x21), SY = 10 (0x0A), avec des bits de platine autour qui ne doivent pas déborder.
    let raw = decode([0xC0 | 0x21, 0xC0 | 0x0A, 0x80, 0x00, 0x36, 0xBC]);
    assert_eq!(raw.stick, (33, 10));
    assert_eq!(raw.right_platter, 31);
}

/// Vérifie qu'un seul bouton est vu comme appuyé, quand son bit passe à 0.
fn seul(octet: usize, masque: u8) -> RawButtons {
    let mut ext = REPOS;
    ext[octet] &= !masque;
    decode(ext).buttons
}

#[test]
fn chaque_bouton_est_lu_seul_quand_son_bit_passe_a_zero() {
    let base = RawButtons::default();
    assert_eq!(
        seul(4, 0x20),
        RawButtons {
            left_red: true,
            ..base
        }
    );
    assert_eq!(
        seul(4, 0x10),
        RawButtons {
            minus: true,
            ..base
        }
    );
    assert_eq!(seul(4, 0x04), RawButtons { plus: true, ..base });
    assert_eq!(
        seul(4, 0x02),
        RawButtons {
            right_red: true,
            ..base
        }
    );
    assert_eq!(
        seul(5, 0x80),
        RawButtons {
            left_blue: true,
            ..base
        }
    );
    assert_eq!(
        seul(5, 0x20),
        RawButtons {
            right_green: true,
            ..base
        }
    );
    assert_eq!(
        seul(5, 0x10),
        RawButtons {
            euphoria: true,
            ..base
        }
    );
    assert_eq!(
        seul(5, 0x08),
        RawButtons {
            left_green: true,
            ..base
        }
    );
    assert_eq!(
        seul(5, 0x04),
        RawButtons {
            right_blue: true,
            ..base
        }
    );
}
