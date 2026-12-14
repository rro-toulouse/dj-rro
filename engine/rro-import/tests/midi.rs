//! Chart charté dans REAPER (MIDI) vers Chart JSON : MIDI synthétiques, Chart relu en JSON.

use std::fs;
use std::path::{Path, PathBuf};

use rro_adapters::{wav, NativeMixSource, SymphoniaDecoder};
use rro_core::ports::MixSource;
use rro_core::{Difficulty, ZoneKind};
use rro_import::chart::ChartImport;
use rro_import::midi::{chart_from_midi, convert_midi, MidiChartError};
use serde_json::{json, Value};

mod common;

/// 480 ticks par noire, la valeur par défaut de REAPER.
const PPQ: u16 = 480;
/// Une noire à 120 BPM : 500 000 µs.
const NOIRE_120: u32 = 500_000;
/// Un Mix de 60 s à 48 kHz.
const MIX_FRAMES: usize = 60 * 48_000;

/// Un événement d'une piste MIDI, à son tick absolu.
#[derive(Clone)]
enum Ev {
    /// Note : tick, canal (0 à 15), numéro, vélocité, durée en ticks.
    Note(u32, u8, u8, u8, u32),
    /// Tempo : tick, µs par noire.
    Tempo(u32, u32),
    /// Méta-événement texte : tick, type (0x01 texte, 0x06 marqueur), texte.
    Meta(u32, u8, Vec<u8>),
    /// Octets bruts : tick, message complet (sans delta).
    Brut(u32, Vec<u8>),
}

fn tap(tick: u32, note: u8, duree: u32) -> Ev {
    Ev::Note(tick, 0, note, 100, duree)
}

fn vlq(mut v: u32, out: &mut Vec<u8>) {
    let mut octets = vec![(v & 0x7F) as u8];
    v >>= 7;
    while v > 0 {
        octets.push((v & 0x7F) as u8 | 0x80);
        v >>= 7;
    }
    out.extend(octets.iter().rev());
}

/// Écrit une piste : les notes deviennent note-on et note-off, triés par tick (les note-off
/// d'abord à tick égal).
fn piste(evs: &[Ev]) -> Vec<u8> {
    let mut messages: Vec<(u32, u8, Vec<u8>)> = Vec::new();
    for ev in evs {
        match ev {
            Ev::Note(t, canal, note, vel, duree) => {
                messages.push((*t, 1, vec![0x90 | canal, *note, *vel]));
                messages.push((t + duree, 0, vec![0x80 | canal, *note, 0]));
            }
            Ev::Tempo(t, us) => {
                let b = us.to_be_bytes();
                messages.push((*t, 1, vec![0xFF, 0x51, 3, b[1], b[2], b[3]]));
            }
            Ev::Meta(t, kind, texte) => {
                let mut m = vec![0xFF, *kind];
                vlq(texte.len() as u32, &mut m);
                m.extend(texte);
                messages.push((*t, 1, m));
            }
            Ev::Brut(t, m) => messages.push((*t, 1, m.clone())),
        }
    }
    messages.sort_by_key(|(t, ordre, _)| (*t, *ordre));
    let mut data = Vec::new();
    let mut avant = 0;
    for (t, _, m) in messages {
        vlq(t - avant, &mut data);
        data.extend(m);
        avant = t;
    }
    data.extend([0x00, 0xFF, 0x2F, 0x00]);
    let mut out = b"MTrk".to_vec();
    out.extend((data.len() as u32).to_be_bytes());
    out.extend(data);
    out
}

/// Un fichier MIDI de format 1, une piste par tableau.
fn smf(pistes: &[&[Ev]]) -> Vec<u8> {
    let mut out = b"MThd".to_vec();
    out.extend(6u32.to_be_bytes());
    out.extend(1u16.to_be_bytes());
    out.extend((pistes.len() as u16).to_be_bytes());
    out.extend(PPQ.to_be_bytes());
    for p in pistes {
        out.extend(piste(p));
    }
    out
}

fn essayer(octets: &[u8]) -> Result<ChartImport, MidiChartError> {
    convert_midi(octets, Path::new("chart.mid"), MIX_FRAMES)
}

fn convertir(pistes: &[&[Ev]]) -> ChartImport {
    essayer(&smf(pistes)).unwrap()
}

fn json_de(import: &ChartImport) -> Value {
    serde_json::from_str(&import.json).unwrap()
}

#[test]
fn un_tap_au_tempo_par_defaut_tombe_a_sa_position_avec_un_marker_de_tempo_a_zero() {
    let import = convertir(&[&[tap(2 * u32::from(PPQ), 0, 60)]]);

    let chart = json_de(&import);
    assert_eq!(chart["format"], 1);
    assert_eq!(
        chart["markers"],
        json!([{ "type": "tempo", "start_us": 0, "beat_us": NOIRE_120 }])
    );
    assert_eq!(
        chart["notes"],
        json!([{ "type": "tap", "lane": "green", "start_us": 1_000_000 }])
    );
}

#[test]
fn chaque_tempo_donne_un_marker_de_tempo_et_decale_les_notes_qui_le_suivent() {
    // 120 BPM sur la première mesure, puis 60 BPM : le tick 2 160 tombe à 2 s + 1/2 noire à 60.
    let import = convertir(&[
        &[Ev::Tempo(0, NOIRE_120), Ev::Tempo(1_920, 1_000_000)],
        &[tap(2_160, 1, 60)],
    ]);

    let chart = json_de(&import);
    assert_eq!(
        chart["markers"],
        json!([
            { "type": "tempo", "start_us": 0, "beat_us": NOIRE_120 },
            { "type": "tempo", "start_us": 2_000_000, "beat_us": 1_000_000 },
        ])
    );
    assert_eq!(
        chart["notes"],
        json!([{ "type": "tap", "lane": "blue", "start_us": 2_500_000 }])
    );
}

#[test]
fn le_running_status_et_le_note_on_de_velocite_nulle_sont_compris() {
    // note-on 2 à 0, puis, sans statut, note-on de vélocité 0 (fin) au tick 120.
    let import = convertir(&[&[Ev::Brut(0, vec![0x90, 2, 100]), Ev::Brut(120, vec![2, 0])]]);

    assert_eq!(
        json_de(&import)["notes"],
        json!([{ "type": "tap", "lane": "red", "start_us": 0 }])
    );
}

#[test]
fn au_dela_d_un_seizieme_de_mesure_un_tap_est_une_note_tenue() {
    // 1/16 de mesure = 120 ticks : 121 ticks font une Note tenue, 120 non.
    let import = convertir(&[&[tap(0, 0, 120), tap(480, 0, 960)]]);

    assert_eq!(
        json_de(&import)["notes"],
        json!([
            { "type": "tap", "lane": "green", "start_us": 0 },
            { "type": "tap", "lane": "green", "start_us": 500_000, "end_us": 1_500_000 },
        ])
    );
}

#[test]
fn les_marqueurs_et_les_textes_deviennent_des_sections_et_leur_nom_est_lu_en_utf8() {
    let import = convertir(&[&[
        Ev::Meta(0, 0x06, "Intro".into()),
        Ev::Meta(1_920, 0x01, "Été".into()),
        Ev::Meta(3_840, 0x03, "Nom de piste".into()),
    ]]);

    assert_eq!(
        json_de(&import)["markers"],
        json!([
            { "type": "tempo", "start_us": 0, "beat_us": NOIRE_120 },
            { "type": "section", "start_us": 0, "name": "Intro" },
            { "type": "section", "start_us": 2_000_000, "name": "Été" },
        ])
    );
}

#[test]
fn une_note_16_vise_le_sample_de_sa_velocite_sur_la_lane_de_son_canal() {
    let import = convertir(&[&[
        Ev::Note(0, 0, 16, 1, 480),
        Ev::Note(480, 1, 16, 2, 480),
        Ev::Note(960, 2, 16, 12, 480),
    ]]);

    assert_eq!(
        json_de(&import)["zones"],
        json!([
            { "type": "sample", "lane": "green", "sample": 1, "start_us": 0, "end_us": 500_000 },
            { "type": "sample", "lane": "blue", "sample": 2, "start_us": 500_000, "end_us": 1_000_000 },
            { "type": "sample", "lane": "red", "sample": 12, "start_us": 1_000_000, "end_us": 1_500_000 },
        ])
    );
}

#[test]
fn la_velocite_d_une_zone_d_effets_choisit_l_effet() {
    let import = convertir(&[&[
        Ev::Note(0, 0, 12, 1, 480),
        Ev::Note(480, 0, 13, 2, 480),
        Ev::Note(960, 0, 14, 11, 480),
        Ev::Note(1_440, 0, 22, 100, 480),
    ]]);

    let chart = json_de(&import);
    assert_eq!(
        chart["zones"],
        json!([
            { "type": "fx", "lane": "green", "effect": "filter", "start_us": 0, "end_us": 500_000 },
            { "type": "fx", "lane": "blue", "effect": "beatroll", "start_us": 500_000, "end_us": 1_000_000 },
            { "type": "fx", "lane": "red", "effect": "delay", "start_us": 1_000_000, "end_us": 1_500_000 },
            { "type": "fx", "lane": "all", "effect": "filter", "start_us": 1_500_000, "end_us": 2_000_000 },
        ])
    );
    // Une vélocité sans effet connu est signalée et importée en filter.
    assert_eq!(import.report.warnings.len(), 1);
    assert!(
        import.report.warnings[0].contains("note 22"),
        "{:?}",
        import.report.warnings
    );
}

#[test]
fn les_corrections_de_la_conversion_s_appliquent_et_nomment_la_note_midi() {
    // Scratch vert dans sa Zone, avec un tap vert au même temps : le tap est écarté.
    let import = convertir(&[&[
        Ev::Note(0, 0, 20, 100, 1_920),
        Ev::Note(480, 0, 3, 100, 60),
        Ev::Note(480, 0, 0, 100, 60),
    ]]);

    let chart = json_de(&import);
    assert_eq!(
        chart["notes"],
        json!([{ "type": "scratch", "lane": "green", "direction": "up", "start_us": 500_000 }])
    );
    assert_eq!(import.report.warnings.len(), 1);
    let warning = &import.report.warnings[0];
    assert!(
        warning.contains("note 0 au tick 480 (mesure 1, temps 2)"),
        "{warning}"
    );
}

#[test]
fn un_chart_invalide_est_refuse_en_nommant_la_note_midi_en_cause() {
    // Un scratch sans Zone de scratch.
    let e = essayer(&smf(&[&[tap(1_920, 4, 60)]])).unwrap_err();

    assert_eq!(e.file, Path::new("chart.mid"));
    assert!(
        e.reason.contains("note 4 au tick 1920 (mesure 2, temps 1)"),
        "{}",
        e.reason
    );
}

#[test]
fn un_fichier_qui_n_est_pas_un_midi_standard_est_refuse() {
    let e = essayer(b"RIFF....").unwrap_err();
    assert!(e.reason.contains("MThd"), "{}", e.reason);

    let mut smpte = smf(&[&[]]);
    smpte[12] = 0xE7;
    let e = essayer(&smpte).unwrap_err();
    assert!(e.reason.contains("SMPTE"), "{}", e.reason);

    let tronque = smf(&[&[tap(0, 0, 60)]]);
    let e = essayer(&tronque[..tronque.len() - 3]).unwrap_err();
    assert!(e.reason.contains("tronqué"), "{}", e.reason);
}

#[test]
fn une_note_sans_fin_est_refusee() {
    let e = essayer(&smf(&[&[Ev::Brut(480, vec![0x90, 0, 100])]])).unwrap_err();

    assert!(e.reason.contains("note 0 au tick 480"), "{}", e.reason);
    assert!(e.reason.contains("sans fin"), "{}", e.reason);
}

/// Un Mix natif de 4 s, sans Chart ni samples, et le MIDI `chart.mid` à côté de lui.
fn mix_perso(nom: &str, pistes: &[&[Ev]]) -> (PathBuf, PathBuf) {
    let racine = PathBuf::from(env!("CARGO_TARGET_TMPDIR"))
        .join("chart-from-midi")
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
    let midi = racine.join("chart.mid");
    fs::write(&midi, smf(pistes)).unwrap();
    (midi, mix)
}

#[test]
fn chart_from_midi_ecrit_un_chart_que_le_mix_charge() {
    let (midi, mix) = mix_perso(
        "ecrit",
        &[&[
            Ev::Meta(0, 0x06, "Intro".into()),
            Ev::Note(1_920, 0, 20, 100, 960),
        ]],
    );

    let import = chart_from_midi(&midi, &mix, Difficulty::Hard, false).unwrap();

    assert!(import.report.warnings.is_empty());
    let charge = NativeMixSource::new(SymphoniaDecoder)
        .load(&mix, Some(Difficulty::Hard))
        .unwrap();
    let zones = charge.timeline().zones();
    assert_eq!(zones.len(), 1);
    assert_eq!(zones[0].kind, ZoneKind::Scratch);
    assert_eq!(
        fs::read_to_string(mix.join("chart_hard.json")).unwrap(),
        import.json
    );
}

#[test]
fn chart_from_midi_ne_remplace_un_chart_existant_qu_avec_force() {
    let (midi, mix) = mix_perso("force", &[&[tap(0, 0, 60)]]);
    let existant = mix.join("chart_expert.json");
    fs::write(&existant, r#"{ "format": 1 }"#).unwrap();

    let e = chart_from_midi(&midi, &mix, Difficulty::Expert, false).unwrap_err();
    assert!(e.to_string().contains("--force"), "{e}");
    assert_eq!(fs::read_to_string(&existant).unwrap(), r#"{ "format": 1 }"#);

    chart_from_midi(&midi, &mix, Difficulty::Expert, true).unwrap();
    assert!(fs::read_to_string(&existant).unwrap().contains("tap"));
}

#[test]
fn un_chart_que_le_mix_ne_charge_pas_laisse_l_ancien_en_place() {
    // La Zone vise samples/03.wav, absent du Mix.
    let (midi, mix) = mix_perso("sample-absent", &[&[Ev::Note(0, 2, 16, 3, 480)]]);
    let existant = mix.join("chart_easy.json");
    fs::write(&existant, r#"{ "format": 1 }"#).unwrap();

    let e = chart_from_midi(&midi, &mix, Difficulty::Easy, true).unwrap_err();

    assert!(e.to_string().contains("03.wav"), "{e}");
    assert_eq!(fs::read_to_string(&existant).unwrap(), r#"{ "format": 1 }"#);

    // Avec le sample, le même MIDI passe.
    fs::create_dir_all(mix.join("samples")).unwrap();
    wav::write(&mix.join("samples").join("03.wav"), &[0.0; 960]).unwrap();
    chart_from_midi(&midi, &mix, Difficulty::Easy, true).unwrap();
}

#[test]
fn chart_from_midi_refuse_un_dossier_qui_n_est_pas_un_mix() {
    let (midi, mix) = mix_perso("pas-un-mix", &[&[tap(0, 0, 60)]]);
    fs::remove_file(mix.join("mix.json")).unwrap();

    let e = chart_from_midi(&midi, &mix, Difficulty::Expert, false).unwrap_err();

    assert!(e.to_string().contains("mix.json"), "{e}");
    assert!(!mix.join("chart_expert.json").exists());
}

#[test]
fn la_duree_d_une_note_tenue_se_compte_en_ticks_quel_que_soit_le_tempo() {
    // À 60 BPM, 100 ticks durent 208 ms, plus que 1/16 de mesure à 120 BPM : la Note reste
    // ponctuelle, car elle ne dépasse pas 1/16 de mesure (120 ticks).
    let import = convertir(&[
        &[Ev::Tempo(0, NOIRE_120), Ev::Tempo(1_920, 1_000_000)],
        &[tap(1_920, 0, 100), tap(2_400, 1, 121)],
    ]);

    assert_eq!(
        json_de(&import)["notes"],
        json!([
            { "type": "tap", "lane": "green", "start_us": 2_000_000 },
            { "type": "tap", "lane": "blue", "start_us": 3_000_000, "end_us": 3_252_083 },
        ])
    );
}

#[test]
fn un_tempo_au_tick_0_repris_a_l_identique_avant_toute_note_est_une_amorce_sans_marker() {
    // L'amorce cale le premier temps à 70 ticks (72 917 µs) : seul ce tempo fait un Marker.
    let import = convertir(&[&[
        Ev::Tempo(0, NOIRE_120),
        Ev::Tempo(70, NOIRE_120),
        tap(550, 0, 60),
    ]]);

    let chart = json_de(&import);
    assert_eq!(
        chart["markers"],
        json!([{ "type": "tempo", "start_us": 72_917, "beat_us": NOIRE_120 }])
    );
    assert_eq!(
        chart["notes"],
        json!([{ "type": "tap", "lane": "green", "start_us": 572_917 }])
    );
}

#[test]
fn un_tempo_au_tick_0_suivi_d_une_note_avant_le_tempo_suivant_reste_un_marker() {
    let import = convertir(&[&[
        Ev::Tempo(0, NOIRE_120),
        tap(10, 0, 60),
        Ev::Tempo(70, NOIRE_120),
    ]]);

    let markers = json_de(&import)["markers"].as_array().unwrap().len();
    assert_eq!(markers, 2);
}
