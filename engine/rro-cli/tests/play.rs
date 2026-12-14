//! Seam : arguments de `rro-cli play` (PRD M1). Aucun de ces cas n'ouvre la sortie audio :
//! l'écoute elle-même (CA-19) est manuelle.

use std::process::{Command, Output};

fn play(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_rro-cli"))
        .arg("play")
        .args(args)
        .output()
        .expect("lancement de rro-cli")
}

fn stderr(sortie: &Output) -> String {
    String::from_utf8_lossy(&sortie.stderr).into_owned()
}

#[test]
fn play_sans_mix_affiche_l_usage() {
    let sortie = play(&[]);
    assert!(!sortie.status.success());
    assert!(
        stderr(&sortie).contains("play <mix> [--from <s>]"),
        "{}",
        stderr(&sortie)
    );
}

#[test]
fn un_from_qui_n_est_pas_un_nombre_de_secondes_est_refuse() {
    let sortie = play(&["un-mix", "--from", "abc"]);
    assert!(!sortie.status.success());
    let erreur = stderr(&sortie);
    assert!(
        erreur.contains("--from") && erreur.contains("abc"),
        "{erreur}"
    );
}

#[test]
fn play_d_un_mix_absent_echoue_avant_d_ouvrir_la_sortie_audio() {
    let sortie = play(&["mix-inexistant"]);
    assert!(!sortie.status.success());
    assert!(
        stderr(&sortie).contains("mix-inexistant"),
        "{}",
        stderr(&sortie)
    );
}

#[test]
fn wii_est_accepte_et_un_mix_absent_echoue_avant_d_ouvrir_la_wiimote() {
    for args in [
        &["mix-inexistant", "--wii"][..],
        &["mix-inexistant", "--wii", "--from", "1"][..],
        &["mix-inexistant", "--from", "1", "--wii"][..],
    ] {
        let sortie = play(args);
        assert!(!sortie.status.success());
        let erreur = stderr(&sortie);
        assert!(erreur.contains("mix-inexistant"), "{args:?} : {erreur}");
        assert!(!erreur.contains("Wiimote"), "{args:?} : {erreur}");
    }
}

#[test]
fn une_option_inconnue_de_play_affiche_l_usage_avec_wii() {
    let sortie = play(&["un-mix", "--bavard"]);
    assert!(!sortie.status.success());
    assert!(stderr(&sortie).contains("[--wii]"), "{}", stderr(&sortie));
}

#[test]
fn difficulty_est_accepte_dans_tous_les_ordres_et_l_usage_le_mentionne() {
    for args in [
        &["mix-inexistant", "--difficulty", "expert"][..],
        &[
            "mix-inexistant",
            "--wii",
            "--difficulty",
            "easy",
            "--from",
            "1",
        ][..],
        &["mix-inexistant", "--from", "1", "--difficulty", "beginner"][..],
    ] {
        let sortie = play(args);
        assert!(!sortie.status.success());
        let erreur = stderr(&sortie);
        assert!(erreur.contains("mix-inexistant"), "{args:?} : {erreur}");
        assert!(!erreur.contains("usage"), "{args:?} : {erreur}");
    }
    let sortie = play(&["un-mix", "--bavard"]);
    assert!(
        stderr(&sortie).contains("[--difficulty <d>]"),
        "{}",
        stderr(&sortie)
    );
}

#[test]
fn une_difficulte_inconnue_est_refusee_avec_les_valeurs_possibles() {
    let sortie = play(&["un-mix", "--difficulty", "legende"]);
    assert!(!sortie.status.success());
    let erreur = stderr(&sortie);
    for attendu in ["legende", "beginner", "expert"] {
        assert!(erreur.contains(attendu), "« {attendu} » absent : {erreur}");
    }
}

#[test]
fn un_chart_manquant_echoue_avant_d_ouvrir_la_sortie_audio() {
    let mix = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../tests/golden/mixes/sinus-3-lanes"
    );
    let sortie = play(&[mix, "--difficulty", "expert"]);
    assert!(!sortie.status.success());
    let erreur = stderr(&sortie);
    assert!(erreur.contains("chart_expert.json"), "{erreur}");
    assert!(!erreur.contains("sortie audio"), "{erreur}");
}

#[test]
fn les_options_de_reglage_du_scratch_sont_acceptees_dans_tous_les_ordres() {
    for args in [
        &["mix-inexistant", "--scratch-smoothing", "20"][..],
        &[
            "mix-inexistant",
            "--scratch-ref",
            "0.6",
            "--wii",
            "--difficulty",
            "expert",
        ][..],
        &[
            "mix-inexistant",
            "--difficulty",
            "expert",
            "--scratch-ref",
            "0.5",
            "--scratch-smoothing",
            "0",
        ][..],
    ] {
        let sortie = play(args);
        assert!(!sortie.status.success());
        let erreur = stderr(&sortie);
        assert!(erreur.contains("mix-inexistant"), "{args:?} : {erreur}");
        assert!(!erreur.contains("usage"), "{args:?} : {erreur}");
    }
    let sortie = play(&["un-mix", "--bavard"]);
    let usage = stderr(&sortie);
    for option in ["[--scratch-smoothing <ms>]", "[--scratch-ref <tours/s>]"] {
        assert!(usage.contains(option), "« {option} » absent : {usage}");
    }
}

#[test]
fn une_valeur_de_reglage_invalide_est_refusee_en_citant_l_option() {
    for (option, valeur) in [
        ("--scratch-smoothing", "-1"),
        ("--scratch-smoothing", "abc"),
        ("--scratch-ref", "0"),
        ("--scratch-ref", "-0.5"),
        ("--scratch-ref", "vite"),
    ] {
        let sortie = play(&["un-mix", option, valeur]);
        assert!(!sortie.status.success());
        let erreur = stderr(&sortie);
        assert!(
            erreur.contains(option) && erreur.contains(valeur),
            "{option} {valeur} : {erreur}"
        );
    }
}

#[test]
fn la_fenetre_de_la_platine_se_regle_et_une_valeur_invalide_est_refusee() {
    let sortie = play(&["mix-inexistant", "--wii", "--platter-window", "80"]);
    assert!(!sortie.status.success());
    let erreur = stderr(&sortie);
    assert!(
        erreur.contains("mix-inexistant") && !erreur.contains("usage"),
        "{erreur}"
    );
    for valeur in ["-5", "large"] {
        let sortie = play(&["un-mix", "--platter-window", valeur]);
        let erreur = stderr(&sortie);
        assert!(
            erreur.contains("--platter-window") && erreur.contains(valeur),
            "{valeur} : {erreur}"
        );
    }
    let usage = stderr(&play(&["un-mix", "--bavard"]));
    assert!(usage.contains("[--platter-window <ms>]"), "{usage}");
}

#[test]
fn les_options_de_reglage_du_rewind_sont_acceptees_dans_tous_les_ordres() {
    for args in [
        &["mix-inexistant", "--rewind-speed", "-2.5"][..],
        &[
            "mix-inexistant",
            "--wii",
            "--rewind-duration",
            "150",
            "--difficulty",
            "expert",
        ][..],
        &[
            "mix-inexistant",
            "--rewind-effect",
            "800",
            "--rewind-speed",
            "-1",
            "--rewind-duration",
            "80",
        ][..],
    ] {
        let sortie = play(args);
        assert!(!sortie.status.success());
        let erreur = stderr(&sortie);
        assert!(erreur.contains("mix-inexistant"), "{args:?} : {erreur}");
        assert!(!erreur.contains("usage"), "{args:?} : {erreur}");
    }
    let usage = stderr(&play(&["un-mix", "--bavard"]));
    for option in [
        "[--rewind-speed <tours/s>]",
        "[--rewind-duration <ms>]",
        "[--rewind-effect <ms>]",
    ] {
        assert!(usage.contains(option), "« {option} » absent : {usage}");
    }
}

#[test]
fn une_valeur_de_reglage_du_rewind_invalide_est_refusee_en_citant_l_option() {
    for (option, valeur) in [
        ("--rewind-speed", "1.5"),
        ("--rewind-speed", "0"),
        ("--rewind-speed", "vite"),
        ("--rewind-duration", "0"),
        ("--rewind-duration", "-10"),
        ("--rewind-effect", "0"),
        ("--rewind-effect", "long"),
    ] {
        let sortie = play(&["un-mix", option, valeur]);
        assert!(!sortie.status.success());
        let erreur = stderr(&sortie);
        assert!(
            erreur.contains(option) && erreur.contains(valeur),
            "{option} {valeur} : {erreur}"
        );
    }
}
