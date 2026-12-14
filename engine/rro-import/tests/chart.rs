//! Chart Events vers Chart JSON (PRD M6, CA-3) : Chart Events synthétiques, Chart relu en JSON.

use std::path::Path;

use rro_core::Lane;
use rro_import::chart::{
    convert, ChartEvent, ChartEvents, ChartImport, ChartImportError, StringTable,
};
use serde_json::{json, Value};

/// Un Chart Event que la conversion n'importe pas : il occupe l'index 0 de chaque Chart.
const BPM: u32 = 0x0B00_0002;
/// 120 BPM : une mesure de 4/4 dure 2 s, soit 2 000 000 µs.
const BPM_120: f32 = 120.0;
/// Un Mix de 60 s à 48 kHz.
const MIX_FRAMES: usize = 60 * 48_000;
/// Lanes des samples 0 à 2 ; le sample 3 n'a pas de Lane connue.
const LANES: [Option<Lane>; 4] = [Some(Lane::Green), Some(Lane::Blue), Some(Lane::Red), None];
const FICHIER: &str = "chart.mid";

/// Un Chart Event : temps et longueur en mesures, numéro, donnée brute.
struct Rec(f32, u32, f32, u32);

/// Des Chart Events au tempo `bpm`, précédés d'un Chart Event BPM (index 0). Les temps sont
/// arrondis une fois chacun, la fin une seule fois depuis `temps + durée`.
fn chart_events(bpm: f32, recs: &[Rec], strings: &[u8]) -> ChartEvents {
    let bpm_f64 = f64::from(bpm);
    let us_f64 = |measures: f64| (measures * 240.0 / bpm_f64 * 1_000_000.0).round() as i64;
    let us = |measures: f32| us_f64(f64::from(measures));
    let mut tous = vec![Rec(0.0, BPM, 0.0, bpm.to_bits())];
    tous.extend(recs.iter().map(|r| Rec(r.0, r.1, r.2, r.3)));
    let events = tous
        .iter()
        .enumerate()
        .map(|(index, &Rec(time, kind, length, data))| ChartEvent {
            index,
            kind,
            start_us: us(time),
            length_us: us(length),
            end_us: us_f64(f64::from(time) + f64::from(length)),
            data,
        })
        .collect();
    ChartEvents::new(events, StringTable::utf8(strings.to_vec()), bpm)
}

/// Convertit des Chart Events synthétiques à 120 BPM.
fn essayer(recs: &[Rec], strings: &[u8]) -> Result<ChartImport, ChartImportError> {
    let chart = chart_events(BPM_120, recs, strings);
    convert(&chart, Path::new(FICHIER), &LANES, MIX_FRAMES)
}

fn convertir(recs: &[Rec], strings: &[u8]) -> ChartImport {
    essayer(recs, strings).unwrap()
}

fn json_de(import: &ChartImport) -> Value {
    serde_json::from_str(&import.json).unwrap()
}

#[test]
fn les_zones_de_scratch_d_euphoria_et_de_centre_force_vont_sur_leur_lane() {
    let import = convertir(
        &[
            Rec(1.0, 20, 0.5, 0),
            Rec(2.0, 21, 0.25, 0),
            Rec(3.0, 15, 1.0, 0),
            Rec(5.0, 23, 2.0, 0),
        ],
        &[],
    );

    let chart = json_de(&import);
    assert_eq!(chart["format"], 1);
    assert_eq!(
        chart["zones"],
        json!([
            { "type": "scratch", "lane": "green", "start_us": 2_000_000, "end_us": 3_000_000 },
            { "type": "scratch", "lane": "blue", "start_us": 4_000_000, "end_us": 4_500_000 },
            { "type": "euphoria", "lane": "red", "start_us": 6_000_000, "end_us": 8_000_000 },
            { "type": "forced-centre", "lane": "red", "start_us": 10_000_000, "end_us": 14_000_000 },
        ])
    );
}

#[test]
fn les_crossfades_9_10_11_deviennent_des_notes_blue_centre_green() {
    let import = convertir(
        &[
            Rec(1.0, 9, 0.5, 0x60),
            Rec(2.0, 10, 0.5, 0x60),
            Rec(3.0, 11, 0.5, 0x60),
        ],
        &[],
    );

    assert_eq!(
        json_de(&import)["notes"],
        json!([
            { "type": "crossfade", "target": "blue", "start_us": 2_000_000 },
            { "type": "crossfade", "target": "centre", "start_us": 4_000_000 },
            { "type": "crossfade", "target": "green", "start_us": 6_000_000 },
        ])
    );
}

const FILTER: u32 = 0x05FF_FFFF;
const BEATROLL: u32 = 0x0600_0000;
const DELAY: u32 = 0x0600_0009;

#[test]
fn une_zone_d_effets_prend_l_effet_de_l_enregistrement_parallele() {
    let import = convertir(
        &[
            Rec(1.0, 12, 1.0, 0),
            Rec(1.0, FILTER, 1.0, 0),
            Rec(3.0, BEATROLL, 1.0, 0),
            Rec(3.0, 13, 1.0, 0),
            Rec(5.0, 14, 0.5, 0),
            Rec(5.0, DELAY, 0.5, 0),
            // Même temps, autre longueur : ce n'est pas l'effet de la Zone 22 de 2 mesures.
            Rec(7.0, BEATROLL, 1.0, 0),
            Rec(7.0, 22, 2.0, 0),
            Rec(7.0, DELAY, 2.0, 0),
        ],
        &[],
    );

    assert_eq!(
        json_de(&import)["zones"],
        json!([
            { "type": "fx", "lane": "green", "effect": "filter", "start_us": 2_000_000, "end_us": 4_000_000 },
            { "type": "fx", "lane": "blue", "effect": "beatroll", "start_us": 6_000_000, "end_us": 8_000_000 },
            { "type": "fx", "lane": "red", "effect": "delay", "start_us": 10_000_000, "end_us": 11_000_000 },
            { "type": "fx", "lane": "all", "effect": "delay", "start_us": 14_000_000, "end_us": 18_000_000 },
        ])
    );
}

#[test]
fn un_effet_inconnu_ou_absent_devient_filter_avec_un_avertissement() {
    // Index 0 : le BPM ; 1 : la Zone Flanger ; 2 : son effet ; 3 : une Zone sans effet.
    let import = convertir(
        &[
            Rec(1.0, 13, 1.0, 0),
            Rec(1.0, 0x0600_0005, 1.0, 0),
            Rec(3.0, 12, 1.0, 0),
        ],
        &[],
    );

    let zones = &json_de(&import)["zones"];
    assert_eq!(zones[0]["effect"], "filter");
    assert_eq!(zones[1]["effect"], "filter");
    let avertissements = &import.report.warnings;
    assert_eq!(avertissements.len(), 2, "{avertissements:?}");
    assert!(
        avertissements[0].contains("enregistrement 1"),
        "{avertissements:?}"
    );
    assert!(
        avertissements[0].contains("0x06000005"),
        "{avertissements:?}"
    );
    assert!(
        avertissements[1].contains("enregistrement 3"),
        "{avertissements:?}"
    );
}

#[test]
fn une_zone_de_sample_prend_le_numero_suivant_et_la_lane_de_son_sample() {
    let import = convertir(
        &[
            Rec(1.0, 16, 1.0, 0),
            Rec(3.0, 16, 1.0, 2),
            // Le sample 3 n'a pas de Lane connue, le sample 9 n'existe pas : écartées.
            Rec(5.0, 16, 1.0, 3),
            Rec(7.0, 16, 1.0, 9),
        ],
        &[],
    );

    assert_eq!(
        json_de(&import)["zones"],
        json!([
            { "type": "sample", "lane": "green", "sample": 1, "start_us": 2_000_000, "end_us": 4_000_000 },
            { "type": "sample", "lane": "red", "sample": 3, "start_us": 6_000_000, "end_us": 8_000_000 },
        ])
    );
    assert_eq!(import.report.discarded_sample_zones, 2);
}

const SECTION: u32 = 0x09FF_FFFF;

#[test]
fn le_tempo_et_les_sections_deviennent_des_markers() {
    let import = convertir(
        &[
            Rec(0.0, 0x0B00_0001, 0.0, 500_000),
            Rec(0.0, SECTION, 0.0, 0),
            // Nom vide, puis position hors de la table : la Section prend son numéro.
            Rec(2.0, SECTION, 0.0, 6),
            Rec(4.0, SECTION, 0.0, 4_000),
            Rec(6.0, 0x0B00_0001, 0.0, 400_000),
        ],
        b"Intro\0\0",
    );

    assert_eq!(
        json_de(&import)["markers"],
        json!([
            { "type": "tempo", "start_us": 0, "beat_us": 500_000 },
            { "type": "section", "start_us": 0, "name": "Intro" },
            { "type": "section", "start_us": 4_000_000, "name": "Section 2" },
            { "type": "section", "start_us": 8_000_000, "name": "Section 3" },
            { "type": "tempo", "start_us": 12_000_000, "beat_us": 400_000 },
        ])
    );
}

#[test]
fn le_rapport_compte_par_type_ce_qui_n_est_pas_importe() {
    let import = convertir(
        &[
            // Battle et transition megamix : hors périmètre.
            Rec(1.0, 26, 0.0, 0x60),
            Rec(1.5, 26, 0.0, 0x60),
            Rec(2.0, 30, 0.0, 0x60),
            Rec(3.0, 34, 1.0, 0),
            Rec(3.0, 0x0AFF_FFFF, 0.0, 0),
            // Consommé par la Zone d'effets : pas dans le rapport.
            Rec(5.0, 12, 1.0, 0),
            Rec(5.0, FILTER, 1.0, 0),
            // Sans Zone d'effets : ignoré.
            Rec(8.0, DELAY, 1.0, 0),
        ],
        &[],
    );

    let ignores: Vec<(u32, usize)> = import
        .report
        .ignored
        .iter()
        .map(|(&k, &n)| (k, n))
        .collect();
    assert_eq!(
        ignores,
        vec![
            (26, 2),
            (30, 1),
            (34, 1),
            (DELAY, 1),
            (0x0AFF_FFFF, 1),
            (BPM, 1)
        ]
    );
}

#[test]
fn deux_zones_d_effets_qui_se_chevauchent_font_echouer_l_import_en_nommant_l_enregistrement() {
    let erreur = essayer(
        &[
            Rec(1.0, 12, 2.0, 0),
            Rec(1.0, FILTER, 2.0, 0),
            Rec(2.0, 12, 1.0, 0),
            Rec(2.0, FILTER, 1.0, 0),
        ],
        &[],
    )
    .unwrap_err();

    assert_eq!(erreur.file, Path::new(FICHIER));
    assert_eq!(erreur.index, 3);
    assert_eq!(erreur.other, Some(1));
    assert!(erreur.rule.contains("chevauche"), "{erreur}");
    let texte = erreur.to_string();
    assert!(
        texte.starts_with("chart.mid : enregistrement 3 : "),
        "{texte}"
    );
    assert!(texte.contains("enregistrement 1"), "{texte}");
}

#[test]
fn une_zone_qui_depasse_le_mix_fait_echouer_l_import() {
    // Le Mix dure 60 s = 30 mesures : la Zone finit à 61 s.
    let erreur = essayer(&[Rec(1.0, 20, 0.5, 0), Rec(29.5, 21, 1.0, 0)], &[]).unwrap_err();

    assert_eq!(erreur.index, 2);
    assert_eq!(erreur.other, None);
    assert!(erreur.rule.contains("durée du Mix"), "{erreur}");
}

#[test]
fn une_note_ou_un_marker_en_double_nomme_ses_deux_enregistrements() {
    // Index 1 : une Zone, pour que les index du Chart et de la source diffèrent.
    let note = essayer(
        &[
            Rec(0.5, 20, 0.5, 0),
            Rec(1.0, 9, 0.5, 0),
            Rec(1.0, 11, 0.5, 0),
        ],
        &[],
    )
    .unwrap_err();
    let marker = essayer(
        &[
            Rec(0.5, 20, 0.5, 0),
            Rec(1.0, 0x0B00_0001, 0.0, 500_000),
            Rec(1.0, 0x0B00_0001, 0.0, 500_000),
        ],
        &[],
    )
    .unwrap_err();

    assert_eq!((note.index, note.other), (3, Some(2)), "{note}");
    assert_eq!((marker.index, marker.other), (3, Some(2)), "{marker}");
}

#[test]
fn le_rapport_s_affiche_en_texte() {
    let import = convertir(
        &[
            Rec(1.0, 26, 0.0, 0x60),
            Rec(1.5, 26, 0.0, 0x60),
            Rec(3.0, 12, 1.0, 0),
            Rec(5.0, 16, 1.0, 3),
        ],
        &[],
    );

    assert_eq!(
        import.report.to_string(),
        "Enregistrements non importés, par type :\n\
         \x20 0x0000001a : 2\n\
         \x20 0x0b000002 : 1\n\
         Zones de sample écartées (sample sans Lane connue) : 1\n\
         Avertissements :\n\
         \x20 enregistrement 3 : Zone d'effets sans enregistrement d'effet, importée en filter\n"
    );
}

#[test]
fn les_taps_scratchs_et_spikes_deviennent_des_notes_de_jeu() {
    // À 120 BPM, 1/16 de mesure vaut 125 000 µs.
    let import = convertir(
        &[
            Rec(1.0, 20, 2.0, 0),
            Rec(1.0, 0, 0.03125, 0x60),
            Rec(1.25, 3, 0.0625, 0x60),
            // 3/32 de mesure : au-delà de 1/16, donc tenu.
            Rec(1.5, 5, 0.09375, 0x60),
            Rec(2.0, 7, 0.0, 0x60),
            Rec(3.5, 21, 1.0, 0),
            Rec(3.5, 4, 0.0, 0x60),
            Rec(3.75, 6, 0.0, 0x60),
            Rec(4.0, 8, 0.5, 0x60),
            Rec(5.0, 1, 0.5, 0x60),
            Rec(5.25, 2, 0.0, 0x60),
            Rec(6.0, 27, 0.5, 0x60),
            Rec(6.5, 28, 0.0, 0x60),
            Rec(7.0, 29, 0.0, 0x60),
        ],
        &[],
    );

    assert_eq!(
        json_de(&import)["notes"],
        json!([
            { "type": "tap", "lane": "green", "start_us": 2_000_000 },
            { "type": "scratch", "lane": "green", "direction": "up", "start_us": 2_500_000 },
            { "type": "scratch", "lane": "green", "direction": "down", "start_us": 3_000_000, "end_us": 3_187_500 },
            { "type": "scratch", "lane": "green", "direction": "any", "start_us": 4_000_000 },
            { "type": "scratch", "lane": "blue", "direction": "up", "start_us": 7_000_000 },
            { "type": "scratch", "lane": "blue", "direction": "down", "start_us": 7_500_000 },
            { "type": "scratch", "lane": "blue", "direction": "any", "start_us": 8_000_000, "end_us": 9_000_000 },
            { "type": "tap", "lane": "blue", "start_us": 10_000_000, "end_us": 11_000_000 },
            { "type": "tap", "lane": "red", "start_us": 10_500_000 },
            // Un spike n'est jamais tenu.
            { "type": "spike", "target": "green", "start_us": 12_000_000 },
            { "type": "spike", "target": "blue", "start_us": 13_000_000 },
            { "type": "spike", "target": "centre", "start_us": 14_000_000 },
        ])
    );
}

#[test]
fn une_note_de_jeu_refusee_nomme_son_enregistrement() {
    // Un scratch Green sans Zone de scratch Green.
    let hors_zone = essayer(&[Rec(0.5, 21, 0.5, 0), Rec(1.0, 3, 0.0, 0x60)], &[]).unwrap_err();
    assert_eq!((hors_zone.index, hors_zone.other), (2, None), "{hors_zone}");
    assert!(hors_zone.rule.contains("Zone de scratch"), "{hors_zone}");
}

#[test]
fn un_scratch_tenu_qui_finit_avec_sa_zone_finit_au_meme_microseconde() {
    // 7 BPM : deux quarts de mesure arrondis séparément dépasseraient la demi-mesure d'1 µs.
    let chart = chart_events(
        7.0,
        &[Rec(0.25, 20, 0.25, 0), Rec(0.25, 7, 0.25, 0x60)],
        &[],
    );

    let import = convert(&chart, Path::new(FICHIER), &LANES, MIX_FRAMES).unwrap();

    let json = json_de(&import);
    assert_eq!(json["zones"][0]["end_us"], 17_142_857);
    assert_eq!(json["notes"][0]["end_us"], 17_142_857);
}

#[test]
fn une_scratch_zone_s_etend_jusqu_a_couvrir_un_scratch_qui_deborde_de_sa_fin() {
    // Des Charts réels : un scratch commence pile à la fin de sa Zone, un scratch tenu la
    // dépasse d'un millième de mesure.
    let import = convertir(
        &[
            Rec(1.0, 20, 0.5, 0),
            Rec(1.5, 3, 0.03125, 0x60),
            Rec(3.0, 21, 0.25, 0),
            Rec(3.125, 4, 0.126, 0x60),
        ],
        &[],
    );

    let json = json_de(&import);
    assert_eq!(json["zones"][0]["end_us"], 3_062_500);
    assert_eq!(json["zones"][1]["end_us"], 6_502_000);
    assert_eq!(
        import
            .report
            .warnings
            .iter()
            .filter(|w| w.contains("Zone de scratch étendue"))
            .count(),
        2,
        "{:?}",
        import.report.warnings
    );
}

#[test]
fn un_tap_hors_red_qui_coincide_avec_un_scratch_est_ecarte_avec_un_avertissement() {
    // Des Charts réels : un tap de l'autre Lane au même temps qu'un scratch,
    // que `docs/engine.md` §7.2 interdit. Le tap red, lui, reste.
    let import = convertir(
        &[
            Rec(1.0, 20, 0.5, 0),
            Rec(1.25, 1, 0.03125, 0x60),
            Rec(1.25, 2, 0.03125, 0x60),
            Rec(1.25, 3, 0.03125, 0x60),
        ],
        &[],
    );

    let json = json_de(&import);
    let notes = json["notes"].as_array().unwrap();
    assert_eq!(notes.len(), 2, "{notes:?}");
    assert!(notes.iter().all(|n| n["lane"] != "blue"), "{notes:?}");
    assert!(
        import
            .report
            .warnings
            .iter()
            .any(|w| w.contains("enregistrement 2 : tap blue écarté")),
        "{:?}",
        import.report.warnings
    );
}

#[test]
fn le_crossfade_freestyle_17_31_32_devient_une_zone_red_et_des_reperes_green_blue() {
    // À 120 BPM, 1/16 de mesure vaut 125 000 µs : un repère plus long est tenu.
    let import = convertir(
        &[
            Rec(1.0, 17, 2.0, 100),
            Rec(1.0, 31, 0.03125, 100),
            Rec(1.5, 32, 0.125, 100),
            Rec(1.5, 31, 0.0625, 100),
        ],
        &[],
    );

    let chart = json_de(&import);
    assert_eq!(
        chart["zones"],
        json!([
            { "type": "freestyle-crossfade", "lane": "red", "start_us": 2_000_000, "end_us": 6_000_000 },
        ])
    );
    assert_eq!(
        chart["notes"],
        json!([
            { "type": "freestyle", "target": "green", "start_us": 2_000_000 },
            { "type": "freestyle", "target": "blue", "start_us": 3_000_000, "end_us": 3_250_000 },
            { "type": "freestyle", "target": "green", "start_us": 3_000_000 },
        ])
    );
    // Seul le BPM reste non importé.
    let ignores: Vec<u32> = import.report.ignored.keys().copied().collect();
    assert_eq!(ignores, vec![BPM], "{}", import.report);
}
