//! Disposition mémoire des messages, telle que docs/web/files-moteur.md la décrit et que le
//! worklet la lit (web/src/moteur/format.ts, etat.ts, commandes.ts).

use std::mem::{offset_of, size_of};

use rro_web::{CommandMessage, EventMessage, SnapshotMessage};

#[test]
fn une_commande_fait_32_octets() {
    assert_eq!(size_of::<CommandMessage>(), 32);
    assert_eq!(offset_of!(CommandMessage, kind), 0);
    assert_eq!(offset_of!(CommandMessage, word), 4);
    assert_eq!(offset_of!(CommandMessage, at), 8);
    assert_eq!(offset_of!(CommandMessage, x), 16);
    assert_eq!(offset_of!(CommandMessage, y), 24);
    assert_eq!(offset_of!(CommandMessage, z), 28);
}

#[test]
fn un_engine_event_fait_16_octets() {
    assert_eq!(size_of::<EventMessage>(), 16);
    assert_eq!(offset_of!(EventMessage, kind), 0);
    assert_eq!(offset_of!(EventMessage, arg), 4);
    assert_eq!(offset_of!(EventMessage, position), 8);
}

#[test]
fn le_snapshot_fait_144_octets_f64_d_abord() {
    assert_eq!(size_of::<SnapshotMessage>(), 144);
    assert_eq!(offset_of!(SnapshotMessage, song_position), 0);
    assert_eq!(offset_of!(SnapshotMessage, output_clock), 8);
    assert_eq!(offset_of!(SnapshotMessage, crossfader_position), 16);
    assert_eq!(offset_of!(SnapshotMessage, commands_rejected), 96);
    assert_eq!(offset_of!(SnapshotMessage, output_latency), 104);
    assert_eq!(offset_of!(SnapshotMessage, state), 112);
    assert_eq!(offset_of!(SnapshotMessage, buttons), 124);
    assert_eq!(offset_of!(SnapshotMessage, commands_pending), 140);
}
