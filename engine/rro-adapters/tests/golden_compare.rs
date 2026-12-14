//! Seam : comparaison golden par blocs, testée seule (PRD M1, CA-9 partie négative).

use rro_adapters::golden::{compare, Mismatch, BLOCK_FRAMES};

const FRAMES: usize = 8 * BLOCK_FRAMES;

fn signal() -> Vec<f32> {
    (0..FRAMES * 2)
        .map(|i| ((i as f32) * 0.01).sin() * 0.5)
        .collect()
}

#[test]
fn deux_pcm_identiques_sont_conformes() {
    assert_eq!(compare(&signal(), &signal()), Ok(()));
}

#[test]
fn un_ecart_de_moins_100_dbfs_est_tolere() {
    let attendu = signal();
    let obtenu: Vec<f32> = attendu.iter().map(|s| s + 1e-5).collect();
    assert_eq!(compare(&obtenu, &attendu), Ok(()));
}

#[test]
fn un_bloc_altere_est_signale_par_son_indice_et_son_temps() {
    let attendu = signal();
    let mut obtenu = attendu.clone();
    // Altération de −40 dBFS au milieu du bloc 5.
    let milieu = (5 * BLOCK_FRAMES + BLOCK_FRAMES / 2) * 2;
    for s in &mut obtenu[milieu..milieu + 64] {
        *s += 0.01;
    }

    match compare(&obtenu, &attendu) {
        Err(Mismatch::Block {
            index,
            time_s,
            rms_dbfs,
        }) => {
            assert_eq!(index, 5);
            assert!((time_s - 5.0 * 1024.0 / 48_000.0).abs() < 1e-9);
            assert!(rms_dbfs > -80.0, "rms {rms_dbfs}");
        }
        autre => panic!("attendu un écart au bloc 5, obtenu {autre:?}"),
    }
}

#[test]
fn des_durees_differentes_sont_signalees() {
    let attendu = signal();
    let obtenu = &attendu[..attendu.len() - 2];
    assert_eq!(
        compare(obtenu, &attendu),
        Err(Mismatch::Length {
            actual_frames: FRAMES - 1,
            expected_frames: FRAMES,
        })
    );
}
