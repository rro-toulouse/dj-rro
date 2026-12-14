//! Seam : validation du Chart JSON sur des textes en mémoire (PRD M5a, #84, CA-2).
//!
//! `parse_chart(texte, mix_frames)` : le message d'erreur nomme le tableau (`marker`, `note`,
//! `zone`), l'index et la valeur fautive. Mix de 1 s (48 000 frames, 1 000 000 µs).

use rro_adapters::parse_chart;
use rro_core::{CrossfadeTarget, Lane, ZoneKind};

const UNE_SECONDE: usize = 48_000;

fn refus(json: &str) -> String {
    parse_chart(json, UNE_SECONDE).expect_err("Chart invalide accepté")
}

fn assert_contient(message: &str, attendus: &[&str]) {
    for attendu in attendus {
        assert!(
            message.contains(attendu),
            "« {attendu} » absent de : {message}"
        );
    }
}

#[test]
fn un_chart_complet_valide_se_charge() {
    let timeline = parse_chart(
        r#"{ "format": 1,
             "markers": [ { "type": "tempo", "start_us": 0, "beat_us": 500000 },
                          { "type": "section", "start_us": 500000, "name": "Drop" } ],
             "notes": [ { "type": "crossfade", "target": "blue", "start_us": 250000 } ],
             "zones": [ { "type": "euphoria", "lane": "red", "start_us": 0, "end_us": 500000 } ] }"#,
        UNE_SECONDE,
    )
    .expect("Chart valide");
    assert_eq!(timeline.tempo_markers()[0].beat_frames, 24_000.0);
    assert_eq!(timeline.sections()[0].start, 24_000);
    assert_eq!(timeline.crossfade_notes()[0].target, CrossfadeTarget::Blue);
    assert_eq!(timeline.zones()[0].kind, ZoneKind::Euphoria);
    assert_eq!(timeline.zones()[0].lane, Lane::Red);
}

#[test]
fn un_type_de_marker_inconnu_est_refuse() {
    assert_contient(
        &refus(r#"{ "format": 1, "markers": [ { "type": "bpm", "start_us": 0 } ] }"#),
        &["marker 0", "bpm"],
    );
}

#[test]
fn un_tempo_sans_duree_de_temps_positive_est_refuse() {
    assert_contient(
        &refus(
            r#"{ "format": 1, "markers": [ { "type": "tempo", "start_us": 0, "beat_us": 500000 },
                                            { "type": "tempo", "start_us": 500000, "beat_us": 0 } ] }"#,
        ),
        &["marker 1", "beat_us", "0"],
    );
}

#[test]
fn une_section_sans_nom_est_refusee() {
    assert_contient(
        &refus(
            r#"{ "format": 1, "markers": [ { "type": "section", "start_us": 0, "name": "" } ] }"#,
        ),
        &["marker 0", "nom"],
    );
}

#[test]
fn deux_markers_du_meme_type_a_la_meme_position_sont_refuses() {
    assert_contient(
        &refus(
            r#"{ "format": 1, "markers": [ { "type": "section", "start_us": 0, "name": "A" },
                                            { "type": "tempo", "start_us": 0, "beat_us": 500000 },
                                            { "type": "section", "start_us": 0, "name": "B" } ] }"#,
        ),
        &["marker 2", "marker 0"],
    );
}

#[test]
fn un_marker_hors_de_la_duree_du_mix_est_refuse() {
    assert_contient(
        &refus(
            r#"{ "format": 1, "markers": [ { "type": "section", "start_us": 1000000, "name": "Fin" } ] }"#,
        ),
        &["marker 0", "1000000", "durée du Mix"],
    );
}

#[test]
fn une_note_ou_une_cible_inconnue_est_refusee() {
    assert_contient(
        &refus(
            r#"{ "format": 1, "notes": [ { "type": "tap", "target": "green", "start_us": 0 } ] }"#,
        ),
        &["note 0", "tap"],
    );
    assert_contient(
        &refus(
            r#"{ "format": 1, "notes": [ { "type": "crossfade", "target": "rouge", "start_us": 0 } ] }"#,
        ),
        &["note 0", "rouge"],
    );
}

#[test]
fn deux_notes_de_crossfade_a_la_meme_position_sont_refusees() {
    assert_contient(
        &refus(
            r#"{ "format": 1, "notes": [ { "type": "crossfade", "target": "green", "start_us": 0 },
                                          { "type": "crossfade", "target": "blue", "start_us": 0 } ] }"#,
        ),
        &["note 1", "note 0"],
    );
}

#[test]
fn une_note_hors_de_la_duree_du_mix_est_refusee() {
    assert_contient(
        &refus(
            r#"{ "format": 1, "notes": [ { "type": "crossfade", "target": "green", "start_us": -1 } ] }"#,
        ),
        &["note 0", "-1", "durée du Mix"],
    );
}

#[test]
fn une_zone_d_euphoria_ou_de_centre_force_hors_de_la_lane_red_est_refusee() {
    for kind in ["euphoria", "forced-centre"] {
        let json = format!(
            r#"{{ "format": 1, "zones": [ {{ "type": "{kind}", "lane": "green", "start_us": 0, "end_us": 500000 }} ] }}"#
        );
        assert_contient(&refus(&json), &["zone 0", kind, "red"]);
    }
}

#[test]
fn deux_zones_d_euphoria_qui_se_chevauchent_sont_refusees() {
    assert_contient(
        &refus(
            r#"{ "format": 1, "zones": [ { "type": "euphoria", "lane": "red", "start_us": 0, "end_us": 500000 },
                                          { "type": "euphoria", "lane": "red", "start_us": 400000, "end_us": 900000 } ] }"#,
        ),
        &["zone 1", "chevauche", "zone 0"],
    );
}

// --- Zones d'effets et de sample (PRD M5b, #100, CA-1) -----------------------------------------

#[test]
fn des_zones_fx_et_sample_valides_se_chargent() {
    use rro_core::EffectKind;
    let timeline = parse_chart(
        r#"{ "format": 1, "zones": [
             { "type": "fx", "lane": "green", "effect": "filter", "start_us": 0, "end_us": 250000 },
             { "type": "fx", "lane": "all", "effect": "delay", "start_us": 500000, "end_us": 750000 },
             { "type": "sample", "lane": "red", "sample": 3, "start_us": 0, "end_us": 500000 } ] }"#,
        UNE_SECONDE,
    )
    .expect("Chart valide");
    let z = timeline.zones();
    assert_eq!(
        z[0].kind,
        ZoneKind::Effect {
            effect: EffectKind::Filter,
            all: false
        }
    );
    assert_eq!(z[0].lane, Lane::Green);
    assert_eq!(
        z[1].kind,
        ZoneKind::Effect {
            effect: EffectKind::Delay,
            all: true
        }
    );
    assert_eq!(z[1].lane, Lane::Red);
    assert_eq!(z[2].kind, ZoneKind::Sample(3));
}

#[test]
fn un_effet_inconnu_est_refuse() {
    assert_contient(
        &refus(
            r#"{ "format": 1, "zones": [ { "type": "fx", "lane": "green", "effect": "flanger", "start_us": 0, "end_us": 1000 } ] }"#,
        ),
        &["zone 0", "flanger"],
    );
}

#[test]
fn deux_zones_d_effets_qui_se_chevauchent_sur_une_lane_sont_refusees() {
    assert_contient(
        &refus(
            r#"{ "format": 1, "zones": [
                 { "type": "fx", "lane": "blue", "effect": "filter", "start_us": 0, "end_us": 500000 },
                 { "type": "fx", "lane": "blue", "effect": "delay", "start_us": 400000, "end_us": 900000 } ] }"#,
        ),
        &["zone 1", "chevauche", "zone 0"],
    );
}

#[test]
fn une_zone_all_qui_chevauche_une_zone_d_effets_est_refusee() {
    assert_contient(
        &refus(
            r#"{ "format": 1, "zones": [
                 { "type": "fx", "lane": "green", "effect": "filter", "start_us": 0, "end_us": 500000 },
                 { "type": "fx", "lane": "all", "effect": "delay", "start_us": 400000, "end_us": 900000 } ] }"#,
        ),
        &["zone 1", "chevauche", "zone 0"],
    );
}

#[test]
fn la_lane_all_est_reservee_aux_zones_fx() {
    assert_contient(
        &refus(
            r#"{ "format": 1, "zones": [ { "type": "sample", "lane": "all", "sample": 1, "start_us": 0, "end_us": 1000 } ] }"#,
        ),
        &["zone 0", "all"],
    );
}

#[test]
fn un_numero_de_sample_absent_ou_hors_de_1_a_99_est_refuse() {
    for (json, valeur) in [
        (
            r#"{ "format": 1, "zones": [ { "type": "sample", "lane": "red", "start_us": 0, "end_us": 1000 } ] }"#,
            "sample",
        ),
        (
            r#"{ "format": 1, "zones": [ { "type": "sample", "lane": "red", "sample": 0, "start_us": 0, "end_us": 1000 } ] }"#,
            "0",
        ),
        (
            r#"{ "format": 1, "zones": [ { "type": "sample", "lane": "red", "sample": 100, "start_us": 0, "end_us": 1000 } ] }"#,
            "100",
        ),
    ] {
        assert_contient(&refus(json), &["zone 0", valeur]);
    }
}
