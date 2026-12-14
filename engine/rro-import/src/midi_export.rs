//! Chart JSON vers MIDI standard, à retoucher dans REAPER (`docs/import/midi.md`) : l'inverse de
//! [`crate::midi`]. `chart-from-midi` relit le fichier et redonne le Chart, à moins d'un demi-tick
//! près pour ce qui tombe hors de la grille.

use std::fs;
use std::path::Path;

use rro_adapters::{chart_file_name, NativeMixSource, SymphoniaDecoder};
use rro_core::ports::MixSource;
use rro_core::Difficulty;
use serde::Deserialize;

use crate::error::ImportError;

/// Ticks par noire : la valeur par défaut des projets REAPER récents.
const PPQ: u16 = 960;
/// Durée d'une Note ponctuelle dans le MIDI : une quadruple croche, sous le seuil des Notes
/// tenues (un quart de noire), et assez longue pour se voir dans REAPER.
const POINT_TICKS: u64 = PPQ as u64 / 16;
/// Note-off, méta-événements, puis note-on : à tick égal, une Zone finit avant que la suivante
/// commence, et le tempo est posé avant les notes.
const ORDER_OFF: u8 = 0;
const ORDER_META: u8 = 1;
const ORDER_ON: u8 = 2;

#[derive(Deserialize)]
struct ChartIn {
    markers: Vec<Item>,
    notes: Vec<Item>,
    zones: Vec<Item>,
}

/// Un élément du Chart, quel que soit son tableau.
#[derive(Deserialize)]
struct Item {
    #[serde(rename = "type")]
    kind: String,
    lane: Option<String>,
    direction: Option<String>,
    target: Option<String>,
    effect: Option<String>,
    sample: Option<u8>,
    start_us: i64,
    end_us: Option<i64>,
    beat_us: Option<u32>,
    name: Option<String>,
}

/// Les µs du Chart en ticks : (tick, µs, µs par noire) de chaque tempo, triés.
struct TempoMap(Vec<(u64, i64, u32)>);

impl TempoMap {
    fn tick(&self, us: i64) -> u64 {
        let &(tick, at, beat) = self
            .0
            .iter()
            .rev()
            .find(|s| s.1 <= us)
            .unwrap_or(&self.0[0]);
        let delta = (us - at) as f64 * f64::from(PPQ) / f64::from(beat);
        (tick as f64 + delta).round().max(0.0) as u64
    }
}

fn vlq(mut v: u64, out: &mut Vec<u8>) {
    let mut bytes = vec![(v & 0x7F) as u8];
    v >>= 7;
    while v > 0 {
        bytes.push((v & 0x7F) as u8 | 0x80);
        v >>= 7;
    }
    out.extend(bytes.iter().rev());
}

fn meta(kind: u8, payload: &[u8]) -> Vec<u8> {
    let mut m = vec![0xFF, kind];
    vlq(payload.len() as u64, &mut m);
    m.extend(payload);
    m
}

/// Le numéro de note (table MIDI de dj-rro), le canal et la vélocité d'un élément ; `None` pour un Marker.
fn note_of(item: &Item, array: &str) -> Result<(u8, u8, u8), String> {
    let lane = item.lane.as_deref();
    let target = item.target.as_deref();
    let wrong = || {
        format!(
            "{array} : {} à {} µs inconnu de l'export MIDI",
            item.kind, item.start_us
        )
    };
    let note = match (array, item.kind.as_str()) {
        ("notes", "tap") => match lane {
            Some("green") => 0,
            Some("blue") => 1,
            Some("red") => 2,
            _ => return Err(wrong()),
        },
        ("notes", "scratch") => {
            let base = match item.direction.as_deref() {
                Some("up") => 3,
                Some("down") => 5,
                Some("any") => 7,
                _ => return Err(wrong()),
            };
            match lane {
                Some("green") => base,
                Some("blue") => base + 1,
                _ => return Err(wrong()),
            }
        }
        ("notes", "crossfade") => match target {
            Some("blue") => 9,
            Some("centre") => 10,
            Some("green") => 11,
            _ => return Err(wrong()),
        },
        ("notes", "spike") => match target {
            Some("green") => 27,
            Some("blue") => 28,
            Some("centre") => 29,
            _ => return Err(wrong()),
        },
        ("notes", "freestyle") => match target {
            Some("green") => 31,
            Some("blue") => 32,
            _ => return Err(wrong()),
        },
        ("zones", "scratch") => match lane {
            Some("green") => 20,
            Some("blue") => 21,
            _ => return Err(wrong()),
        },
        ("zones", "euphoria") => 15,
        ("zones", "freestyle-crossfade") => 17,
        ("zones", "forced-centre") => 23,
        ("zones", "fx") => {
            let note = match lane {
                Some("green") => 12,
                Some("blue") => 13,
                Some("red") => 14,
                Some("all") => 22,
                _ => return Err(wrong()),
            };
            let velocity = match item.effect.as_deref() {
                Some("filter") => 1,
                Some("beatroll") => 2,
                Some("delay") => 11,
                _ => return Err(wrong()),
            };
            return Ok((note, 0, velocity));
        }
        ("zones", "sample") => {
            let channel = match lane {
                Some("green") => 0,
                Some("blue") => 1,
                Some("red") => 2,
                _ => return Err(wrong()),
            };
            let sample = item.sample.filter(|&s| (1..=127).contains(&s));
            return Ok((16, channel, sample.ok_or_else(wrong)?));
        }
        _ => return Err(wrong()),
    };
    Ok((note, 0, 100))
}

/// Convertit le texte d'un `chart_<diff>.json` en fichier MIDI standard (format 0, 960 ticks par
/// noire) :
/// - chaque Marker de tempo devient un tempo et une mesure de 4/4 qui commence là ;
/// - un premier tempo hors de zéro est précédé d'une amorce au même tempo depuis le tick 0, pour
///   que la grille de REAPER tombe sur les temps du Chart ;
/// - chaque Section devient un marqueur ;
/// - Notes et Zones deviennent des notes MIDI selon le tableau de `docs/import/midi.md`.
pub fn chart_to_midi(json: &str) -> Result<Vec<u8>, String> {
    let chart: ChartIn = serde_json::from_str(json).map_err(|e| e.to_string())?;
    let mut tempos: Vec<&Item> = chart.markers.iter().filter(|m| m.kind == "tempo").collect();
    tempos.sort_by_key(|m| m.start_us);
    let beat = |m: &Item| {
        m.beat_us
            .filter(|&b| b > 0 && b <= 0xFF_FFFF)
            .ok_or_else(|| {
                format!(
                    "Marker de tempo à {} µs sans beat_us utilisable",
                    m.start_us
                )
            })
    };
    let first = *tempos.first().ok_or("le Chart n'a aucun Marker de tempo")?;
    let mut events: Vec<(u64, u8, Vec<u8>)> = Vec::new();
    let tempo = |tick: u64, b: u32, events: &mut Vec<(u64, u8, Vec<u8>)>| {
        events.push((tick, ORDER_META, meta(0x51, &b.to_be_bytes()[1..])));
        // Une mesure de 4/4 commence au tempo : 24 clocks par battement, 8 triples croches par
        // noire.
        events.push((tick, ORDER_META, meta(0x58, &[4, 2, 24, 8])));
    };
    let b0 = beat(first)?;
    // L'amorce : le tempo du premier Marker dès le tick 0, jusqu'au premier temps du Chart.
    let lead_in = (first.start_us as f64 * f64::from(PPQ) / f64::from(b0)).round() as u64;
    let mut map = if lead_in > 0 {
        events.push((0, ORDER_META, meta(0x51, &b0.to_be_bytes()[1..])));
        TempoMap(vec![(0, 0, b0)])
    } else {
        TempoMap(vec![(0, first.start_us, b0)])
    };
    for m in &tempos {
        let tick = map.tick(m.start_us);
        let b = beat(m)?;
        if tick > 0 {
            map.0.push((tick, m.start_us, b));
        }
        tempo(tick, b, &mut events);
    }
    for m in chart.markers.iter().filter(|m| m.kind == "section") {
        let name = m.name.as_deref().unwrap_or_default();
        events.push((
            map.tick(m.start_us),
            ORDER_META,
            meta(0x06, name.as_bytes()),
        ));
    }
    for (array, items) in [("notes", &chart.notes), ("zones", &chart.zones)] {
        for item in items.iter() {
            let (note, channel, velocity) = note_of(item, array)?;
            let start = map.tick(item.start_us);
            let end = match item.end_us {
                Some(end) => map.tick(end).max(start + 1),
                None if array == "zones" => {
                    return Err(format!(
                        "zones : {} à {} µs sans end_us",
                        item.kind, item.start_us
                    ))
                }
                None => start + POINT_TICKS,
            };
            events.push((start, ORDER_ON, vec![0x90 | channel, note, velocity]));
            events.push((end, ORDER_OFF, vec![0x80 | channel, note, 0]));
        }
    }
    events.sort_by_key(|(tick, order, _)| (*tick, *order));
    let mut track = Vec::new();
    let mut previous = 0;
    for (tick, _, message) in events {
        vlq(tick - previous, &mut track);
        track.extend(message);
        previous = tick;
    }
    track.extend([0x00, 0xFF, 0x2F, 0x00]);
    let mut out = b"MThd".to_vec();
    out.extend(6u32.to_be_bytes());
    out.extend(0u16.to_be_bytes());
    out.extend(1u16.to_be_bytes());
    out.extend(PPQ.to_be_bytes());
    out.extend(b"MTrk");
    out.extend((track.len() as u32).to_be_bytes());
    out.extend(track);
    Ok(out)
}

/// Écrit dans `out` le MIDI du Chart de `difficulty` du Mix natif `mix_dir`, après avoir chargé le
/// Mix dans cette Difficulté (le Chart est donc valide). Un fichier existant n'est remplacé
/// qu'avec `force`.
pub fn export_chart_midi(
    mix_dir: &Path,
    difficulty: Difficulty,
    out: &Path,
    force: bool,
) -> Result<(), ImportError> {
    if out.exists() && !force {
        return Err(ImportError(format!(
            "{} existe déjà : passez --force pour le remplacer",
            out.display()
        )));
    }
    NativeMixSource::new(SymphoniaDecoder)
        .load(mix_dir, Some(difficulty))
        .map_err(|e| {
            ImportError(format!(
                "{} : le Mix ne se charge pas en {} : {e:?}",
                mix_dir.display(),
                difficulty.name()
            ))
        })?;
    let chart = mix_dir.join(chart_file_name(difficulty));
    let json = fs::read_to_string(&chart)
        .map_err(|e| ImportError(format!("{} : {e}", chart.display())))?;
    let midi =
        chart_to_midi(&json).map_err(|e| ImportError(format!("{} : {e}", chart.display())))?;
    fs::write(out, midi).map_err(|e| ImportError(format!("{} : {e}", out.display())))
}
