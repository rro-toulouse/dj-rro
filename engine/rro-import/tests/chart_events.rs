//! Chart Events numérotés (la table MIDI de dj-rro) vers Chart JSON, construits sans fichier
//! (PRD M20, ticket 2).

use std::path::Path;

use rro_import::chart::{convert, ChartEvent, ChartEvents, StringTable};
use serde_json::{json, Value};

/// Un Mix de 60 s à 48 kHz.
const MIX_FRAMES: usize = 60 * 48_000;

fn ponctuel(index: usize, kind: u32, start_us: i64, data: u32) -> ChartEvent {
    ChartEvent {
        index,
        kind,
        start_us,
        length_us: 0,
        end_us: start_us,
        data,
    }
}

#[test]
fn des_chart_events_construits_sans_fichier_deviennent_un_chart() {
    // La position d'un nom compte depuis le début de la table ; les noms sont en UTF-8.
    let events = vec![
        ponctuel(0, 0x0B00_0001, 0, 500_000),
        ponctuel(1, 0x09FF_FFFF, 0, 0),
        ponctuel(2, 0x09FF_FFFF, 2_000_000, 6),
    ];
    let strings = StringTable::utf8("Intro\0Pont é\0".as_bytes().to_vec());
    let chart = ChartEvents::new(events, strings, 120.0);

    let import = convert(&chart, Path::new("chart.mid"), &[], MIX_FRAMES).unwrap();

    let json: Value = serde_json::from_str(&import.json).unwrap();
    assert_eq!(
        json["markers"],
        json!([
            { "type": "tempo", "start_us": 0, "beat_us": 500_000 },
            { "type": "section", "start_us": 0, "name": "Intro" },
            { "type": "section", "start_us": 2_000_000, "name": "Pont é" },
        ])
    );
}

#[test]
fn une_table_latin1_compte_ses_positions_depuis_sa_base() {
    let strings = StringTable::latin1(b"charteur\0Pont \xe9\0".to_vec(), 32);
    let chart = ChartEvents::new(Vec::new(), strings, 120.0);

    assert_eq!(chart.string(32 + 9).as_deref(), Some("Pont é"));
    assert_eq!(chart.string(31), None);
}
