//! Chart JSON vers MIDI pour REAPER (`docs/import/midi.md`) : l'aller-retour par
//! `chart-from-midi` redonne le Chart.

use std::fs;
use std::path::{Path, PathBuf};

use rro_core::Difficulty;
use rro_import::midi::convert_midi;
use rro_import::midi_export::{chart_to_midi, export_chart_midi};
use serde_json::{json, Value};

mod common;

/// Un Mix de 60 s à 48 kHz.
const MIX_FRAMES: usize = 60 * 48_000;

/// Les éléments d'un tableau du Chart, triés par début puis par texte : l'ordre des éléments
/// simultanés ne compte pas.
fn tries(valeur: &Value) -> Vec<String> {
    let mut v: Vec<(i64, String)> = valeur
        .as_array()
        .unwrap()
        .iter()
        .map(|e| (e["start_us"].as_i64().unwrap(), e.to_string()))
        .collect();
    v.sort();
    v.into_iter().map(|(_, s)| s).collect()
}

fn aller_retour(chart: &Value) -> Value {
    let midi = chart_to_midi(&chart.to_string()).unwrap();
    let import = convert_midi(&midi, Path::new("chart.mid"), MIX_FRAMES).unwrap();
    serde_json::from_str(&import.json).unwrap()
}

#[test]
fn un_chart_sur_la_grille_revient_identique_de_l_aller_retour() {
    // 120 BPM : une noire = 500 000 µs.
    let chart = json!({
        "format": 1,
        "markers": [
            { "type": "tempo", "start_us": 0, "beat_us": 500_000 },
            { "type": "section", "start_us": 0, "name": "Intro" },
            { "type": "section", "start_us": 8_000_000, "name": "Refrain" },
        ],
        "notes": [
            { "type": "crossfade", "target": "centre", "start_us": 0 },
            { "type": "tap", "lane": "green", "start_us": 500_000 },
            { "type": "tap", "lane": "red", "start_us": 750_000, "end_us": 1_250_000 },
            { "type": "crossfade", "target": "blue", "start_us": 1_500_000 },
            { "type": "scratch", "lane": "blue", "direction": "up", "start_us": 2_000_000 },
            { "type": "scratch", "lane": "blue", "direction": "down", "start_us": 2_250_000 },
            { "type": "scratch", "lane": "blue", "direction": "any", "start_us": 2_500_000, "end_us": 3_500_000 },
            { "type": "crossfade", "target": "green", "start_us": 4_000_000 },
            { "type": "tap", "lane": "blue", "start_us": 4_500_000 },
            { "type": "crossfade", "target": "centre", "start_us": 6_000_000 },
        ],
        "zones": [
            { "type": "scratch", "lane": "blue", "start_us": 2_000_000, "end_us": 4_000_000 },
            { "type": "fx", "lane": "blue", "effect": "filter", "start_us": 4_000_000, "end_us": 6_000_000 },
            { "type": "fx", "lane": "all", "effect": "delay", "start_us": 6_000_000, "end_us": 7_000_000 },
            { "type": "fx", "lane": "green", "effect": "beatroll", "start_us": 7_000_000, "end_us": 8_000_000 },
            { "type": "euphoria", "lane": "red", "start_us": 8_000_000, "end_us": 12_000_000 },
            { "type": "forced-centre", "lane": "red", "start_us": 6_000_000, "end_us": 7_000_000 },
        ],
    });

    let retour = aller_retour(&chart);

    for tableau in ["markers", "notes", "zones"] {
        assert_eq!(tries(&retour[tableau]), tries(&chart[tableau]), "{tableau}");
    }
}

#[test]
fn le_premier_temps_hors_de_zero_est_cale_par_une_amorce_a_moins_d_un_tick_pres() {
    // Le premier temps d'Ascend, à 130 BPM : 34 ms.
    let chart = json!({
        "format": 1,
        "markers": [{ "type": "tempo", "start_us": 34_000, "beat_us": 461_538 }],
        "notes": [{ "type": "tap", "lane": "blue", "start_us": 1_880_154 }],
        "zones": [],
    });

    let retour = aller_retour(&chart);

    let markers = retour["markers"].as_array().unwrap();
    assert_eq!(markers.len(), 1, "{markers:?}");
    assert_eq!(markers[0]["beat_us"], 461_538);
    // Un tick à 960 par noire dure 481 µs : l'écart reste sous un demi-tick.
    let ecart = |a: &Value, b: i64| (a["start_us"].as_i64().unwrap() - b).abs();
    assert!(ecart(&markers[0], 34_000) <= 241, "{markers:?}");
    assert!(
        ecart(&retour["notes"][0], 1_880_154) <= 241,
        "{}",
        retour["notes"]
    );
}

#[test]
fn un_chart_mal_forme_est_refuse() {
    let e = chart_to_midi(r#"{ "format": 1, "markers": [] }"#).unwrap_err();

    assert!(e.contains("notes"), "{e}");
}

/// Un Mix natif de 4 s, avec un Chart Easy : un tap à 1 s.
fn mix_avec_chart(nom: &str) -> PathBuf {
    let racine = PathBuf::from(env!("CARGO_TARGET_TMPDIR"))
        .join("chart-to-midi")
        .join(nom);
    let _ = fs::remove_dir_all(&racine);
    let mix = racine.join("mix");
    fs::create_dir_all(&mix).unwrap();
    common::stems_silencieux(&mix, 4);
    fs::write(
        mix.join("mix.json"),
        r#"{ "format": 1, "title": "Perso", "artist": "Moi" }"#,
    )
    .unwrap();
    let chart = json!({
        "format": 1,
        "markers": [{ "type": "tempo", "start_us": 0, "beat_us": 500_000 }],
        "notes": [{ "type": "tap", "lane": "green", "start_us": 1_000_000 }],
        "zones": [],
    });
    fs::write(mix.join("chart_easy.json"), chart.to_string()).unwrap();
    mix
}

#[test]
fn export_chart_midi_ecrit_le_midi_du_chart_du_mix_et_ne_l_ecrase_qu_avec_force() {
    let mix = mix_avec_chart("export");
    let sortie = mix.parent().unwrap().join("easy.mid");

    export_chart_midi(&mix, Difficulty::Easy, &sortie, false).unwrap();
    let import = convert_midi(&fs::read(&sortie).unwrap(), &sortie, MIX_FRAMES).unwrap();
    let chart: Value = serde_json::from_str(&import.json).unwrap();
    assert_eq!(
        chart["notes"],
        json!([{ "type": "tap", "lane": "green", "start_us": 1_000_000 }])
    );

    let e = export_chart_midi(&mix, Difficulty::Easy, &sortie, false).unwrap_err();
    assert!(e.to_string().contains("--force"), "{e}");
    export_chart_midi(&mix, Difficulty::Easy, &sortie, true).unwrap();

    let e = export_chart_midi(&mix, Difficulty::Expert, &sortie, true).unwrap_err();
    assert!(e.to_string().contains("expert"), "{e}");
}
