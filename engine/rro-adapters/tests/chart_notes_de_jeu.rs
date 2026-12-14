//! Seam : Notes de jeu du Chart JSON (PRD M7a, #133, CA-1) : `tap`, `scratch`, `spike` et Notes
//! tenues, sur des textes en mémoire. Mix de 1 s (48 000 frames, 1 000 000 µs).

use rro_adapters::parse_chart;
use rro_core::{CrossfadeTarget, Lane, PlayNote, PlayNoteKind, ScratchDirection};

const UNE_SECONDE: usize = 48_000;

/// Un Chart avec une Zone de scratch Green de 0,1 s à 0,5 s et une Blue de 0,6 s à 0,9 s.
fn chart(notes: &str) -> String {
    format!(
        r#"{{ "format": 1,
              "zones": [ {{ "type": "scratch", "lane": "green", "start_us": 100000, "end_us": 500000 }},
                         {{ "type": "scratch", "lane": "blue", "start_us": 600000, "end_us": 900000 }} ],
              "notes": [ {notes} ] }}"#
    )
}

fn refus(notes: &str) -> String {
    parse_chart(&chart(notes), UNE_SECONDE).expect_err("Chart invalide accepté")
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
fn les_taps_scratchs_et_spikes_deviennent_des_notes_de_jeu_triees_en_frames() {
    let timeline = parse_chart(
        &chart(
            r#"{ "type": "spike", "target": "centre", "start_us": 950000 },
               { "type": "tap", "lane": "red", "start_us": 200000 },
               { "type": "scratch", "lane": "green", "direction": "up", "start_us": 200000 },
               { "type": "tap", "lane": "green", "start_us": 50000, "end_us": 90000 },
               { "type": "scratch", "lane": "blue", "direction": "any", "start_us": 600000, "end_us": 900000 },
               { "type": "scratch", "lane": "green", "direction": "down", "start_us": 300000 },
               { "type": "tap", "lane": "blue", "start_us": 50000 },
               { "type": "spike", "target": "green", "start_us": 960000 },
               { "type": "spike", "target": "blue", "start_us": 970000 },
               { "type": "crossfade", "target": "green", "start_us": 0 }"#,
        ),
        UNE_SECONDE,
    )
    .unwrap();

    let note = |kind, start, end| PlayNote { kind, start, end };
    let scratch = |lane, direction| PlayNoteKind::Scratch { lane, direction };
    assert_eq!(
        timeline.play_notes(),
        &[
            note(PlayNoteKind::Tap(Lane::Green), 2_400, Some(4_320)),
            note(PlayNoteKind::Tap(Lane::Blue), 2_400, None),
            note(PlayNoteKind::Tap(Lane::Red), 9_600, None),
            note(scratch(Lane::Green, ScratchDirection::Up), 9_600, None),
            note(scratch(Lane::Green, ScratchDirection::Down), 14_400, None),
            note(
                scratch(Lane::Blue, ScratchDirection::Any),
                28_800,
                Some(43_200)
            ),
            note(PlayNoteKind::Spike(CrossfadeTarget::Centre), 45_600, None),
            note(PlayNoteKind::Spike(CrossfadeTarget::Green), 46_080, None),
            note(PlayNoteKind::Spike(CrossfadeTarget::Blue), 46_560, None),
        ]
    );
    // Les Notes de crossfade ne changent pas.
    assert_eq!(timeline.crossfade_notes().len(), 1);
}

#[test]
fn une_note_tenue_doit_finir_apres_son_debut_et_dans_le_mix() {
    assert_contient(
        &refus(r#"{ "type": "tap", "lane": "red", "start_us": 50000, "end_us": 50000 }"#),
        &["note 0", "end_us (50000)", "start_us (50000)"],
    );
    assert_contient(
        &refus(r#"{ "type": "tap", "lane": "red", "start_us": 50000, "end_us": 1000001 }"#),
        &["note 0", "1000001", "durée du Mix"],
    );
}

#[test]
fn un_crossfade_ou_un_spike_ne_peut_pas_etre_tenu() {
    for note in [
        r#"{ "type": "crossfade", "target": "green", "start_us": 0, "end_us": 10000 }"#,
        r#"{ "type": "spike", "target": "blue", "start_us": 0, "end_us": 10000 }"#,
    ] {
        assert_contient(&refus(note), &["note 0", "end_us", "tenue"]);
    }
}

#[test]
fn une_lane_une_direction_ou_une_cible_inconnue_est_refusee() {
    assert_contient(
        &refus(r#"{ "type": "tap", "lane": "jaune", "start_us": 0 }"#),
        &["note 0", "jaune", "tap"],
    );
    assert_contient(
        &refus(
            r#"{ "type": "scratch", "lane": "green", "direction": "gauche", "start_us": 200000 }"#,
        ),
        &["note 0", "gauche"],
    );
    assert_contient(
        &refus(r#"{ "type": "spike", "target": "red", "start_us": 0 }"#),
        &["note 0", "red"],
    );
    // Pas de Deck Red : pas de scratch Red.
    assert_contient(
        &refus(r#"{ "type": "scratch", "lane": "red", "direction": "up", "start_us": 200000 }"#),
        &["note 0", "scratch", "red"],
    );
}

#[test]
fn un_scratch_doit_tomber_dans_une_zone_de_scratch_de_sa_lane() {
    // Avant la Zone Green (0,1 s à 0,5 s).
    assert_contient(
        &refus(r#"{ "type": "scratch", "lane": "green", "direction": "up", "start_us": 50000 }"#),
        &["note 0", "Zone de scratch", "green"],
    );
    // Dans la Zone Blue, mais sur la Lane Green.
    assert_contient(
        &refus(r#"{ "type": "scratch", "lane": "green", "direction": "up", "start_us": 700000 }"#),
        &["note 0", "Zone de scratch"],
    );
    // Commencé dans la Zone Green, tenu au-delà de sa fin.
    assert_contient(
        &refus(
            r#"{ "type": "scratch", "lane": "green", "direction": "any", "start_us": 400000, "end_us": 510000 }"#,
        ),
        &["note 0", "Zone de scratch"],
    );
    // La fin de la Zone est exclue pour le début du scratch.
    assert_contient(
        &refus(r#"{ "type": "scratch", "lane": "green", "direction": "up", "start_us": 500000 }"#),
        &["note 0", "Zone de scratch"],
    );
}

#[test]
fn seul_un_tap_red_peut_coincider_avec_un_scratch() {
    let message = refus(
        r#"{ "type": "scratch", "lane": "green", "direction": "up", "start_us": 200000 },
           { "type": "tap", "lane": "blue", "start_us": 200000 }"#,
    );
    assert_contient(&message, &["note 1", "note 0", "red"]);
    // Dans l'autre ordre, la Note refusée est le scratch.
    let message = refus(
        r#"{ "type": "tap", "lane": "green", "start_us": 200000 },
           { "type": "scratch", "lane": "green", "direction": "up", "start_us": 200000 }"#,
    );
    assert_contient(&message, &["note 1", "note 0"]);
}

#[test]
fn deux_notes_de_jeu_identiques_a_la_meme_position_sont_refusees() {
    for (a, b) in [
        (
            r#"{ "type": "tap", "lane": "red", "start_us": 50000 }"#,
            r#"{ "type": "tap", "lane": "red", "start_us": 50000, "end_us": 90000 }"#,
        ),
        (
            r#"{ "type": "scratch", "lane": "green", "direction": "up", "start_us": 200000 }"#,
            r#"{ "type": "scratch", "lane": "green", "direction": "down", "start_us": 200000 }"#,
        ),
        (
            r#"{ "type": "spike", "target": "green", "start_us": 50000 }"#,
            r#"{ "type": "spike", "target": "green", "start_us": 50000 }"#,
        ),
    ] {
        let message = refus(&format!("{a}, {b}"));
        assert_contient(&message, &["note 1", "même position que la note 0"]);
    }
    // Deux taps de Lanes différentes, ou deux spikes de cibles différentes, au même instant.
    parse_chart(
        &chart(
            r#"{ "type": "tap", "lane": "green", "start_us": 50000 },
               { "type": "tap", "lane": "blue", "start_us": 50000 },
               { "type": "spike", "target": "green", "start_us": 60000 },
               { "type": "spike", "target": "blue", "start_us": 60000 },
               { "type": "crossfade", "target": "green", "start_us": 50000 }"#,
        ),
        UNE_SECONDE,
    )
    .unwrap();
}

#[test]
fn l_erreur_structuree_nomme_les_deux_notes() {
    let erreur = rro_adapters::validate_chart(
        &chart(
            r#"{ "type": "crossfade", "target": "green", "start_us": 0 },
               { "type": "scratch", "lane": "green", "direction": "up", "start_us": 200000 },
               { "type": "tap", "lane": "blue", "start_us": 200000 }"#,
        ),
        UNE_SECONDE,
    )
    .unwrap_err();

    assert_eq!(
        (erreur.item, erreur.other),
        (Some((rro_adapters::ChartItem::Note, 2)), Some(1))
    );
}
