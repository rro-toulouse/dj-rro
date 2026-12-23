//! Disposition mémoire des tableaux et tampons de la façade, telle que docs/web/page.md la décrit
//! et que la page la lit (web/src/partie/format.ts, juge-page.ts).

use std::mem::{offset_of, size_of};

use rro_page::*;

#[test]
fn un_engine_event_fait_16_octets_comme_dans_la_file() {
    assert_eq!(size_of::<EventMessage>(), 16);
    assert_eq!(offset_of!(EventMessage, kind), 0);
    assert_eq!(offset_of!(EventMessage, arg), 4);
    assert_eq!(offset_of!(EventMessage, position), 8);
}

#[test]
fn une_note_fait_32_octets() {
    assert_eq!(size_of::<NoteMessage>(), 32);
    assert_eq!(offset_of!(NoteMessage, kind), 0);
    assert_eq!(offset_of!(NoteMessage, lane), 4);
    assert_eq!(offset_of!(NoteMessage, direction), 8);
    assert_eq!(offset_of!(NoteMessage, target), 12);
    assert_eq!(offset_of!(NoteMessage, start), 16);
    assert_eq!(offset_of!(NoteMessage, end), 24);
}

#[test]
fn une_zone_fait_24_octets() {
    assert_eq!(size_of::<ZoneMessage>(), 24);
    assert_eq!(offset_of!(ZoneMessage, zone), 0);
    assert_eq!(offset_of!(ZoneMessage, start), 8);
    assert_eq!(offset_of!(ZoneMessage, end), 16);
}

#[test]
fn un_marker_fait_24_octets() {
    assert_eq!(size_of::<MarkerMessage>(), 24);
    assert_eq!(offset_of!(MarkerMessage, kind), 0);
    assert_eq!(offset_of!(MarkerMessage, index), 4);
    assert_eq!(offset_of!(MarkerMessage, start), 8);
    assert_eq!(offset_of!(MarkerMessage, beat_frames), 16);
}

#[test]
fn un_resultat_fait_24_octets() {
    assert_eq!(size_of::<ResultMessage>(), 24);
    assert_eq!(offset_of!(ResultMessage, kind), 0);
    assert_eq!(offset_of!(ResultMessage, note), 4);
    assert_eq!(offset_of!(ResultMessage, position), 8);
    assert_eq!(offset_of!(ResultMessage, offset), 16);
}

#[test]
fn une_commande_du_judge_fait_8_octets() {
    assert_eq!(size_of::<JudgeCommandMessage>(), 8);
    assert_eq!(offset_of!(JudgeCommandMessage, kind), 0);
    assert_eq!(offset_of!(JudgeCommandMessage, word), 4);
}

#[test]
fn l_etat_fait_56_octets_f64_d_abord() {
    // 56 octets de champs : l'alignement du `f64` n'ajoute rien.
    assert_eq!(size_of::<StateMessage>(), 56);
    assert_eq!(offset_of!(StateMessage, score), 0);
    assert_eq!(offset_of!(StateMessage, streak), 8);
    assert_eq!(offset_of!(StateMessage, multiplier), 12);
    assert_eq!(offset_of!(StateMessage, euphoria_segments), 16);
    assert_eq!(offset_of!(StateMessage, euphoria_active), 20);
    assert_eq!(offset_of!(StateMessage, rewind_charges), 24);
    assert_eq!(offset_of!(StateMessage, replaying), 28);
    assert_eq!(offset_of!(StateMessage, result_count), 32);
    assert_eq!(offset_of!(StateMessage, command_count), 36);
    assert_eq!(offset_of!(StateMessage, results_dropped), 40);
    assert_eq!(offset_of!(StateMessage, best_streak), 44);
    assert_eq!(offset_of!(StateMessage, euphoria_phrase), 48);
    assert_eq!(offset_of!(StateMessage, euphoria_beats_left), 52);
}
