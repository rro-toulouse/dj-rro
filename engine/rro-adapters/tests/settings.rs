//! Seam : `JsonSettingsStore`, port `SettingsStore` (PRD M3, CA-10).

use std::path::PathBuf;

use rro_adapters::JsonSettingsStore;
use rro_core::ports::SettingsStore;

fn fichier(nom: &str) -> PathBuf {
    let dossier = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("settings");
    std::fs::create_dir_all(&dossier).unwrap();
    let chemin = dossier.join(nom);
    let _ = std::fs::remove_file(&chemin);
    chemin
}

#[test]
fn une_section_enregistree_se_relit_a_l_identique() {
    let chemin = fichier("relu.json");
    let mut store = JsonSettingsStore::new(&chemin);
    store
        .save("wii", r#"{"side":"right","turns_per_tick":0.02}"#)
        .unwrap();
    let relu = JsonSettingsStore::new(&chemin)
        .load("wii")
        .unwrap()
        .expect("section");
    let valeur: serde_json::Value = serde_json::from_str(&relu).unwrap();
    assert_eq!(
        valeur,
        serde_json::json!({"side": "right", "turns_per_tick": 0.02})
    );
}

#[test]
fn enregistrer_une_section_ne_touche_pas_aux_autres() {
    let chemin = fichier("sections.json");
    let mut store = JsonSettingsStore::new(&chemin);
    store.save("audio", r#"{"offset_us":12000}"#).unwrap();
    store.save("wii", r#"{"side":"left"}"#).unwrap();
    store.save("wii", r#"{"side":"right"}"#).unwrap();
    let audio = store.load("audio").unwrap().expect("section audio");
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&audio).unwrap(),
        serde_json::json!({"offset_us": 12000})
    );
}

#[test]
fn un_fichier_ou_une_section_absents_donnent_none() {
    let chemin = fichier("absent.json");
    let mut store = JsonSettingsStore::new(&chemin);
    assert_eq!(store.load("wii").unwrap(), None);
    store.save("audio", "{}").unwrap();
    assert_eq!(store.load("wii").unwrap(), None);
}

#[test]
fn un_fichier_invalide_donne_une_erreur_qui_nomme_le_fichier() {
    let chemin = fichier("invalide.json");
    std::fs::write(&chemin, "pas du json").unwrap();
    let message = JsonSettingsStore::new(&chemin)
        .load("wii")
        .unwrap_err()
        .to_string();
    assert!(message.contains("invalide.json"), "{message}");
}

#[test]
fn un_texte_invalide_n_est_pas_enregistre() {
    let chemin = fichier("refus.json");
    let mut store = JsonSettingsStore::new(&chemin);
    assert!(store.save("wii", "{pas du json").is_err());
    assert!(!chemin.exists(), "rien n'est écrit");
}

#[test]
fn l_emplacement_par_defaut_est_le_dossier_rro_d_appdata() {
    // PRD M11, CA-4 : le même chemin que `MixLibrary.DefaultPath` côté C#.
    let chemin = JsonSettingsStore::default_path();
    let racine = std::env::var_os("APPDATA").map_or_else(|| PathBuf::from("."), PathBuf::from);
    assert_eq!(chemin, racine.join("rro").join("settings.json"));
}
