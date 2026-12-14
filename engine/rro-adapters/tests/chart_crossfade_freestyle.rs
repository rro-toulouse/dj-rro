//! Seam : crossfade freestyle du Chart JSON : la Zone
//! `freestyle-crossfade` et les Notes `freestyle`, repères Green et Blue. Le moteur les
//! transmet sans changer l'audio. Mix de 1 s (48 000 frames, 1 000 000 µs).

use rro_adapters::parse_chart;
use rro_core::{CrossfadeTarget, Lane, PlayNote, PlayNoteKind, Zone, ZoneKind};

const UNE_SECONDE: usize = 48_000;

fn chart(zones: &str, notes: &str) -> String {
    format!(r#"{{ "format": 1, "zones": [ {zones} ], "notes": [ {notes} ] }}"#)
}

fn refus(zones: &str, notes: &str) -> String {
    parse_chart(&chart(zones, notes), UNE_SECONDE).expect_err("Chart invalide accepté")
}

const ZONE: &str =
    r#"{ "type": "freestyle-crossfade", "lane": "red", "start_us": 100000, "end_us": 500000 }"#;

#[test]
fn la_zone_de_crossfade_freestyle_est_une_zone_red() {
    let timeline = parse_chart(&chart(ZONE, ""), UNE_SECONDE).unwrap();
    assert_eq!(
        timeline.zones(),
        &[Zone {
            kind: ZoneKind::FreestyleCrossfade,
            lane: Lane::Red,
            start: 4_800,
            end: 24_000,
        }]
    );
}

#[test]
fn la_zone_de_crossfade_freestyle_hors_red_est_refusee() {
    let message = refus(
        r#"{ "type": "freestyle-crossfade", "lane": "green", "start_us": 0, "end_us": 10 }"#,
        "",
    );
    assert!(message.contains("zone 0"), "{message}");
    assert!(message.contains("red"), "{message}");
}

#[test]
fn deux_zones_de_crossfade_freestyle_qui_se_chevauchent_sont_refusees() {
    let message = refus(
        &format!(
            r#"{ZONE}, {{ "type": "freestyle-crossfade", "lane": "red", "start_us": 400000, "end_us": 600000 }}"#
        ),
        "",
    );
    assert!(message.contains("chevauche la zone 0"), "{message}");
}

#[test]
fn les_reperes_freestyle_sont_des_notes_de_jeu_green_ou_blue_eventuellement_tenues() {
    let timeline = parse_chart(
        &chart(
            ZONE,
            r#"{ "type": "freestyle", "target": "blue", "start_us": 300000 },
               { "type": "freestyle", "target": "green", "start_us": 200000, "end_us": 250000 },
               { "type": "freestyle", "target": "blue", "start_us": 200000 }"#,
        ),
        UNE_SECONDE,
    )
    .unwrap();
    let note = |target, start, end| PlayNote {
        kind: PlayNoteKind::FreestyleCue(target),
        start,
        end,
    };
    assert_eq!(
        timeline.play_notes(),
        &[
            note(CrossfadeTarget::Green, 9_600, Some(12_000)),
            note(CrossfadeTarget::Blue, 9_600, None),
            note(CrossfadeTarget::Blue, 14_400, None),
        ]
    );
}

#[test]
fn un_repere_freestyle_peut_tomber_hors_de_sa_zone() {
    // Un repère freestyle peut déborder de sa Zone ou la précéder : il reste une Note.
    let timeline = parse_chart(
        &chart(
            ZONE,
            r#"{ "type": "freestyle", "target": "green", "start_us": 50000 }"#,
        ),
        UNE_SECONDE,
    )
    .unwrap();
    assert_eq!(timeline.play_notes().len(), 1);
}

#[test]
fn un_repere_freestyle_centre_ou_sans_cible_est_refuse() {
    let message = refus(
        "",
        r#"{ "type": "freestyle", "target": "centre", "start_us": 0 }"#,
    );
    assert!(message.contains("note 0"), "{message}");
    assert!(message.contains("green ou blue"), "{message}");
    let message = refus("", r#"{ "type": "freestyle", "start_us": 0 }"#);
    assert!(message.contains("green ou blue"), "{message}");
}

#[test]
fn deux_reperes_freestyle_de_meme_cible_au_meme_temps_sont_refuses() {
    let message = refus(
        "",
        r#"{ "type": "freestyle", "target": "blue", "start_us": 0 },
           { "type": "freestyle", "target": "blue", "start_us": 0 }"#,
    );
    assert!(message.contains("même position que la note 0"), "{message}");
}
