//! Seam : binaire `rro-cli golden-compare <expected.wav> <rendu.wav>` (PRD M12, ticket 5). Le test
//! Playwright lui confie la comparaison des rendus du navigateur : la tolérance des golden n'a
//! qu'une implémentation, `rro_adapters::golden`.

use std::path::PathBuf;
use std::process::{Command, Output};

use rro_adapters::wav;

fn dossier() -> PathBuf {
    let dossier = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("rro-cli-golden-compare");
    std::fs::create_dir_all(&dossier).unwrap();
    dossier
}

fn ecrire(nom: &str, pcm: &[f32]) -> PathBuf {
    let chemin = dossier().join(nom);
    wav::write(&chemin, pcm).unwrap();
    chemin
}

fn comparer(attendu: &PathBuf, rendu: &PathBuf) -> Output {
    Command::new(env!("CARGO_BIN_EXE_rro-cli"))
        .arg("golden-compare")
        .arg(attendu)
        .arg(rendu)
        .output()
        .unwrap()
}

/// Un sinus stéréo de `frames` frames.
fn sinus(frames: usize) -> Vec<f32> {
    (0..frames)
        .flat_map(|i| {
            let s = (i as f32 * 440.0 * std::f32::consts::TAU / 48_000.0).sin() * 0.5;
            [s, s]
        })
        .collect()
}

#[test]
fn un_rendu_identique_passe() {
    let attendu = ecrire("identique-attendu.wav", &sinus(4_096));
    let rendu = ecrire("identique-rendu.wav", &sinus(4_096));

    let sortie = comparer(&attendu, &rendu);

    assert!(
        sortie.status.success(),
        "{}",
        String::from_utf8_lossy(&sortie.stderr)
    );
}

#[test]
fn un_rendu_decale_d_une_frame_echoue_avec_le_pire_bloc_en_dbfs() {
    let pcm = sinus(4_096);
    let mut decale = vec![0.0, 0.0];
    decale.extend_from_slice(&pcm[..pcm.len() - 2]);
    let attendu = ecrire("decale-attendu.wav", &pcm);
    let rendu = ecrire("decale-rendu.wav", &decale);

    let sortie = comparer(&attendu, &rendu);

    assert!(!sortie.status.success());
    let erreur = String::from_utf8_lossy(&sortie.stderr);
    assert!(erreur.contains("pire bloc"), "{erreur}");
    assert!(erreur.contains("dBFS"), "{erreur}");
}

#[test]
fn le_pire_bloc_est_celui_dont_l_ecart_est_le_plus_fort_pas_le_premier() {
    let attendu = vec![0.0; 3 * 1_024 * 2];
    let mut rendu = attendu.clone();
    // Bloc 0 : 1e-3 d'écart, −60 dBFS ; bloc 2 : 0,1, −20 dBFS.
    rendu[..1_024 * 2].fill(1e-3);
    rendu[2 * 1_024 * 2..].fill(0.1);
    let attendu = ecrire("pire-attendu.wav", &attendu);
    let rendu = ecrire("pire-rendu.wav", &rendu);

    let sortie = comparer(&attendu, &rendu);

    assert!(!sortie.status.success());
    let erreur = String::from_utf8_lossy(&sortie.stderr);
    assert!(erreur.contains("pire bloc 2 "), "{erreur}");
    assert!(erreur.contains("-20.0 dBFS"), "{erreur}");
}

#[test]
fn une_duree_differente_echoue() {
    let attendu = ecrire("duree-attendu.wav", &sinus(4_096));
    let rendu = ecrire("duree-rendu.wav", &sinus(3_968));

    let sortie = comparer(&attendu, &rendu);

    assert!(!sortie.status.success());
    let erreur = String::from_utf8_lossy(&sortie.stderr);
    assert!(erreur.contains("durée différente"), "{erreur}");
}
