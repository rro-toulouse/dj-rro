//! Seam : la validation d'un Mix par l'API C de `rro-page`, depuis les octets bruts de ses
//! fichiers, comme à l'import (PRD M16, ticket 2, CA-7). Les règles sont celles de
//! `rro_adapters::validate_mix` ; ce test vérifie le passage des fichiers par leurs slots.

mod common;

use std::path::Path;

use common::{frames_du_mix, golden_dir, Facade};
use rro_page::*;
use serde_json::json;

/// Le slot de validation du fichier `nom` du Mix, s'il en a un.
fn slot(nom: &str) -> Option<u32> {
    let charts = ["beginner", "easy", "medium", "hard", "expert"];
    match nom {
        "mix.json" => Some(MIX_SLOT_MIX_JSON),
        _ => {
            for (c, ext) in ["flac", "opus"].iter().enumerate() {
                for (l, lane) in ["green", "blue", "red"].iter().enumerate() {
                    if nom == format!("{lane}.{ext}") {
                        return Some(MIX_SLOT_STEM + 3 * c as u32 + l as u32);
                    }
                }
            }
            if let Some(n) = nom
                .strip_prefix("samples/")
                .and_then(|s| s.strip_suffix(".wav"))
            {
                return n.parse::<u32>().ok().map(|n| MIX_SLOT_SAMPLE + n);
            }
            let d = nom.strip_prefix("chart_")?.strip_suffix(".json")?;
            let i = charts.iter().position(|c| *c == d)?;
            Some(MIX_SLOT_CHART + i as u32 + 1)
        }
    }
}

fn ajouter(facade: &Facade, slot: u32, octets: &[u8]) -> i32 {
    let ptr = unsafe { rro_page_mix_alloc(facade.0, octets.len() as u32) };
    unsafe { std::ptr::copy_nonoverlapping(octets.as_ptr(), ptr, octets.len()) };
    unsafe { rro_page_mix_add(facade.0, slot) }
}

/// Valide le Mix du dossier `dossier` : le masque de ses Difficultés, ou le message d'erreur.
fn valider(facade: &mut Facade, dossier: &Path) -> Result<i32, String> {
    let mut noms = Vec::new();
    for entree in std::fs::read_dir(dossier).unwrap() {
        let entree = entree.unwrap();
        let nom = entree.file_name().into_string().unwrap();
        if entree.path().is_dir() {
            for sous in std::fs::read_dir(entree.path()).unwrap() {
                noms.push(format!(
                    "{nom}/{}",
                    sous.unwrap().file_name().into_string().unwrap()
                ));
            }
        } else {
            noms.push(nom);
        }
    }
    for nom in noms {
        if let Some(slot) = slot(&nom) {
            assert_eq!(
                ajouter(facade, slot, &std::fs::read(dossier.join(&nom)).unwrap()),
                0
            );
        }
    }
    match unsafe { rro_page_mix_validate(facade.0) } {
        n if n >= 0 => Ok(n),
        _ => Err(facade.erreur()),
    }
}

#[test]
fn un_mix_valide_donne_ses_difficultes_et_sa_duree() {
    let mut facade = Facade::new();
    let dossier = golden_dir().join("mixes/judge/taps");
    let masque = valider(&mut facade, &dossier).unwrap();
    // Easy (2) et Expert (5) : les bits 1 et 4.
    assert_eq!(masque, 0b1_0010);
    assert_eq!(
        unsafe { rro_page_mix_frames(facade.0) },
        frames_du_mix(&dossier)
    );
}

#[test]
fn un_mix_invalide_est_refuse_avec_le_message_du_chargement() {
    let mut facade = Facade::new();
    let erreur = valider(&mut facade, &golden_dir().join("mixes/invalides/stem-44k1")).unwrap_err();
    assert!(
        erreur.contains("blue.flac") && erreur.contains("44100"),
        "{erreur}"
    );
}

#[test]
fn chaque_validation_repart_de_zero() {
    let mut facade = Facade::new();
    valider(&mut facade, &golden_dir().join("mixes/invalides/stem-mono")).unwrap_err();
    assert!(valider(&mut facade, &golden_dir().join("mixes/sinus-3-lanes")).is_ok());
    // Sans fichier, rien n'est resté de la validation précédente.
    let erreur = match unsafe { rro_page_mix_validate(facade.0) } {
        n if n >= 0 => panic!("validé sans fichier"),
        _ => facade.erreur(),
    };
    assert!(erreur.contains("mix.json"), "{erreur}");
}

#[test]
fn un_slot_inconnu_est_refuse() {
    let facade = Facade::new();
    assert_eq!(ajouter(&facade, 8, b"x"), -1);
}

#[test]
fn un_mix_en_opus_est_valide_avec_la_duree_de_son_flac() {
    let mut facade = Facade::new();
    assert_eq!(
        valider(&mut facade, &golden_dir().join("mixes/opus/sinus-3-lanes")),
        Ok(0)
    );
    assert_eq!(unsafe { rro_page_mix_frames(facade.0) }, 4.0 * 48_000.0);
}

/// PRD M17, CA-6 : un Stem Opus mono, une durée différente ou un mélange FLAC/Opus est refusé.
#[test]
fn les_mix_en_opus_invalides_sont_refuses() {
    let cas: &[(&str, &[&str])] = &[
        ("opus-mono", &["red.opus", "stéréo"]),
        ("opus-durees-inegales", &["green.opus", "blue.opus", "4800"]),
        (
            "codecs-melanges",
            &["green.flac", "blue.opus", "même codec"],
        ),
        ("stem-double", &["green.flac", "green.opus"]),
    ];
    let mut facade = Facade::new();
    for (nom, attendus) in cas {
        let erreur =
            valider(&mut facade, &golden_dir().join("mixes/invalides").join(nom)).expect_err(nom);
        for attendu in *attendus {
            assert!(erreur.contains(attendu), "{nom} : {erreur}");
        }
    }
}

/// Le code et les paramètres du refus du Mix `dossier` (PRD M18, ticket 2).
fn refus(facade: &mut Facade, dossier: &Path) -> (String, serde_json::Value) {
    valider(facade, dossier).expect_err("Mix accepté");
    facade.code()
}

/// Chaque Mix refusé de `invalides/` donne son code d'erreur et ses paramètres, et non plus un
/// texte en français (PRD M18, ticket 2).
#[test]
fn chaque_refus_donne_son_code_et_ses_parametres() {
    let cas: &[(&str, &str, serde_json::Value)] = &[
        (
            "stem-manquant",
            "FichierManquant",
            json!({ "fichier": "red.flac" }),
        ),
        (
            "stem-44k1",
            "FrequenceInvalide",
            json!({ "fichier": "blue.flac", "frequence": 44100, "attendue": 48000 }),
        ),
        (
            "stem-mono",
            "PasStereo",
            json!({ "fichier": "red.flac", "canaux": 1 }),
        ),
        (
            "opus-mono",
            "PasStereo",
            json!({ "fichier": "red.opus", "canaux": 1 }),
        ),
        (
            "samples",
            "PasStereo",
            json!({ "fichier": "samples/01.wav", "canaux": 1 }),
        ),
        (
            "durees-inegales",
            "DureeDifferente",
            json!({ "reference": "green.flac", "framesReference": 43200,
                    "fichier": "blue.flac", "frames": 48000 }),
        ),
        (
            "opus-durees-inegales",
            "DureeDifferente",
            json!({ "reference": "green.opus", "framesReference": 9600,
                    "fichier": "blue.opus", "frames": 4800 }),
        ),
        (
            "format-inconnu",
            "FormatInconnu",
            json!({ "fichier": "mix.json", "format": 2, "attendu": 1 }),
        ),
        (
            "codecs-melanges",
            "CodecsMelanges",
            json!({ "reference": "green.flac", "fichier": "blue.opus" }),
        ),
        (
            "stem-double",
            "StemDouble",
            json!({ "flac": "green.flac", "opus": "green.opus" }),
        ),
    ];
    let mut facade = Facade::new();
    for (nom, code, params) in cas {
        let dossier = golden_dir().join("mixes/invalides").join(nom);
        assert_eq!(
            refus(&mut facade, &dossier),
            (code.to_string(), params.clone()),
            "{nom}"
        );
    }
}

#[test]
fn un_chart_refuse_donne_son_fichier_son_element_et_le_detail_du_parseur() {
    let mut facade = Facade::new();
    let (code, params) = refus(&mut facade, &golden_dir().join("mixes/invalides/charts"));
    assert_eq!(code, "ChartInvalide");
    assert_eq!(params["fichier"], "chart_beginner.json");
    assert_eq!(params["element"], "zone");
    assert_eq!(params["index"], 0);
    assert!(
        params["detail"].as_str().is_some_and(|d| !d.is_empty()),
        "{params}"
    );
}

/// Les fichiers du Mix `sinus-3-lanes`, sauf `mix.json`, ajoutés à la façade.
fn sinus_sans_mix_json(facade: &Facade) {
    let dossier = golden_dir().join("mixes/sinus-3-lanes");
    for (l, lane) in ["green", "blue", "red"].iter().enumerate() {
        let octets = std::fs::read(dossier.join(format!("{lane}.flac"))).unwrap();
        assert_eq!(ajouter(facade, MIX_SLOT_STEM + l as u32, &octets), 0);
    }
}

fn valider_seul(facade: &Facade) -> (String, serde_json::Value) {
    assert_eq!(unsafe { rro_page_mix_validate(facade.0) }, -1);
    facade.code()
}

#[test]
fn un_mix_json_absent_donne_fichier_manquant() {
    let facade = Facade::new();
    sinus_sans_mix_json(&facade);
    assert_eq!(
        valider_seul(&facade),
        ("FichierManquant".into(), json!({ "fichier": "mix.json" }))
    );
}

#[test]
fn un_mix_json_hors_utf8_donne_texte_non_utf8() {
    let facade = Facade::new();
    sinus_sans_mix_json(&facade);
    assert_eq!(ajouter(&facade, MIX_SLOT_MIX_JSON, &[0xFF, 0xFE]), 0);
    assert_eq!(
        valider_seul(&facade),
        ("TexteNonUtf8".into(), json!({ "fichier": "mix.json" }))
    );
}

#[test]
fn un_mix_json_illisible_donne_le_detail_du_parseur() {
    let facade = Facade::new();
    sinus_sans_mix_json(&facade);
    assert_eq!(ajouter(&facade, MIX_SLOT_MIX_JSON, b"{"), 0);
    let (code, params) = valider_seul(&facade);
    assert_eq!(code, "JsonIllisible");
    assert_eq!(params["fichier"], "mix.json");
    assert!(
        params["detail"].as_str().is_some_and(|d| !d.is_empty()),
        "{params}"
    );
}

#[test]
fn un_fichier_audio_illisible_donne_audio_illisible() {
    let facade = Facade::new();
    assert_eq!(ajouter(&facade, MIX_SLOT_MIX_JSON, br#"{"format": 1}"#), 0);
    for l in 0..3 {
        assert_eq!(ajouter(&facade, MIX_SLOT_STEM + l, b"pas de l'audio"), 0);
    }
    let (code, params) = valider_seul(&facade);
    assert_eq!(code, "AudioIllisible");
    assert_eq!(params["fichier"], "green.flac");
    assert!(
        params["detail"].as_str().is_some_and(|d| !d.is_empty()),
        "{params}"
    );
}

#[test]
fn un_slot_inconnu_donne_son_code() {
    let facade = Facade::new();
    assert_eq!(ajouter(&facade, 8, b"x"), -1);
    assert_eq!(facade.code(), ("SlotInconnu".into(), json!({ "slot": 8 })));
}

#[test]
fn le_message_de_secours_reste_celui_d_aujourd_hui() {
    let mut facade = Facade::new();
    let dossier = golden_dir().join("mixes/invalides/stem-mono");
    assert_eq!(
        valider(&mut facade, &dossier).unwrap_err(),
        "red.flac a 1 canal, stéréo attendue"
    );
}
