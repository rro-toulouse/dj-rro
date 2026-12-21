//! Chart Events numérotés vers Chart JSON (PRD M6, ticket 3) : `chart_<diff>.json` en
//! `format: 1`, avec le rapport de ce qui n'est pas importé.
//!
//! Le numéro d'un Chart Event est celui de la table MIDI de dj-rro (`docs/import/midi.md`).

use std::collections::BTreeMap;
use std::fmt;
use std::path::{Path, PathBuf};

use rro_adapters::{validate_chart, ChartItem};
use rro_core::Lane;
use serde::Serialize;

/// Un Chart Event numéroté, temps en µs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChartEvent {
    /// Position du Chart Event dans sa source (0 = le premier) : les avertissements et les
    /// refus la nomment.
    pub index: usize,
    /// Son numéro dans la table MIDI de dj-rro, ou le type d'un Marker ou d'un effet.
    pub kind: u32,
    pub start_us: i64,
    pub length_us: i64,
    /// Fin : `temps + durée` arrondi une seule fois, pour que deux Chart Events qui finissent
    /// au même temps finissent au même µs (`start_us + length_us` peut dépasser d'1 µs).
    pub end_us: i64,
    /// Donnée brute : un numéro de sample, la position d'un nom, une durée de temps…
    pub data: u32,
}

/// La table des noms de Sections : des chaînes terminées par un 0.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StringTable {
    bytes: Vec<u8>,
    /// La position du premier octet de la table.
    base: usize,
    latin1: bool,
}

impl StringTable {
    /// Une table en UTF-8 dont les positions comptent depuis son premier octet.
    pub fn utf8(bytes: Vec<u8>) -> Self {
        Self {
            bytes,
            base: 0,
            latin1: false,
        }
    }

    /// Une table en latin-1 dont les positions comptent depuis `base`.
    pub fn latin1(bytes: Vec<u8>, base: usize) -> Self {
        Self {
            bytes,
            base,
            latin1: true,
        }
    }
}

/// Les Chart Events d'une Difficulté, avant conversion.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChartEvents {
    /// `events[i].index` vaut `i`.
    pub events: Vec<ChartEvent>,
    strings: StringTable,
    /// Le BPM (`f32`), gardé en bits pour que `ChartEvents` reste `Eq`.
    bpm_bits: u32,
}

impl ChartEvents {
    pub fn new(events: Vec<ChartEvent>, strings: StringTable, bpm: f32) -> Self {
        Self {
            events,
            strings,
            bpm_bits: bpm.to_bits(),
        }
    }

    /// Durée d'une mesure de 4/4, en µs : 240 / BPM secondes.
    pub fn measure_us(&self) -> f64 {
        240.0 / f64::from(f32::from_bits(self.bpm_bits)) * 1_000_000.0
    }

    /// La chaîne que pointe une donnée. Lue en latin-1, elle ne peut pas être mal encodée ; en
    /// UTF-8, une séquence invalide est remplacée. `None` si la position sort de la table ou si
    /// la chaîne n'a pas de 0 final.
    pub fn string(&self, data: u32) -> Option<String> {
        let table = &self.strings;
        let start = (data as usize).checked_sub(table.base)?;
        let rest = table.bytes.get(start..)?;
        let end = rest.iter().position(|&b| b == 0)?;
        let bytes = &rest[..end];
        Some(if table.latin1 {
            bytes.iter().map(|&b| char::from(b)).collect()
        } else {
            String::from_utf8_lossy(bytes).into_owned()
        })
    }
}

/// Marker de tempo : la donnée est la durée d'un temps, en µs.
const TEMPO_KIND: u32 = 0x0B00_0001;
/// Section : la donnée pointe son nom dans la table de chaînes.
const SECTION_KIND: u32 = 0x09FF_FFFF;

/// Index des tableaux du Chart dans `origins`.
const MARKERS: usize = 0;
const NOTES: usize = 1;
const ZONES: usize = 2;

/// Un Chart converti.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChartImport {
    /// Le texte de `chart_<diff>.json`.
    pub json: String,
    /// Ce qui n'a pas été importé tel quel.
    pub report: ImportReport,
}

/// Le rapport d'import d'un Chart : ce qui n'est pas repris tel quel.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ImportReport {
    /// Les remplacements faits, un par enregistrement concerné.
    pub warnings: Vec<String>,
    /// Les Zones de sample dont le sample n'a pas de Lane connue.
    pub discarded_sample_zones: usize,
    /// Les enregistrements non importés, comptés par type : les Notes de jeu (M7), les
    /// enregistrements techniques, les enregistrements d'effet sans Zone.
    pub ignored: BTreeMap<u32, usize>,
}

/// Le texte du rapport, une partie par sorte de perte ; une partie vide n'est pas écrite.
impl fmt::Display for ImportReport {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if !self.ignored.is_empty() {
            writeln!(f, "Enregistrements non importés, par type :")?;
            for (kind, count) in &self.ignored {
                writeln!(f, "  {kind:#010x} : {count}")?;
            }
        }
        if self.discarded_sample_zones > 0 {
            writeln!(
                f,
                "Zones de sample écartées (sample sans Lane connue) : {}",
                self.discarded_sample_zones
            )?;
        }
        if !self.warnings.is_empty() {
            writeln!(f, "Avertissements :")?;
            for warning in &self.warnings {
                writeln!(f, "  {warning}")?;
            }
        }
        Ok(())
    }
}

/// Échec de conversion : le Chart produit enfreint une règle du format natif. Rien n'est
/// corrigé en silence.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChartImportError {
    pub file: PathBuf,
    /// Le Chart Event d'où vient l'élément refusé.
    pub index: usize,
    /// Le Chart Event de l'élément avec lequel il entre en conflit.
    pub other: Option<usize>,
    /// La règle enfreinte, telle que la validation du format natif la donne.
    pub rule: String,
}

impl fmt::Display for ChartImportError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{} : enregistrement {} : {}",
            self.file.display(),
            self.index,
            self.rule
        )?;
        if let Some(other) = self.other {
            write!(f, " (l'autre élément vient de l'enregistrement {other})")?;
        }
        Ok(())
    }
}

impl std::error::Error for ChartImportError {}

#[derive(Serialize)]
pub(crate) struct ChartJson {
    pub(crate) format: u32,
    pub(crate) markers: Vec<MarkerJson>,
    pub(crate) notes: Vec<NoteJson>,
    pub(crate) zones: Vec<ZoneJson>,
}

#[derive(Serialize)]
pub(crate) struct MarkerJson {
    #[serde(rename = "type")]
    pub(crate) kind: &'static str,
    pub(crate) start_us: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) beat_us: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) name: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct NoteJson {
    #[serde(rename = "type")]
    pub(crate) kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) lane: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) direction: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) target: Option<&'static str>,
    pub(crate) start_us: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) end_us: Option<i64>,
}

#[derive(Serialize)]
pub(crate) struct ZoneJson {
    #[serde(rename = "type")]
    pub(crate) kind: &'static str,
    pub(crate) lane: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) effect: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) sample: Option<u32>,
    pub(crate) start_us: i64,
    pub(crate) end_us: i64,
}

fn zone(kind: &'static str, lane: &'static str, r: &ChartEvent) -> ZoneJson {
    ZoneJson {
        kind,
        lane,
        effect: None,
        sample: None,
        start_us: r.start_us,
        end_us: r.end_us,
    }
}

fn lane_name(lane: Lane) -> &'static str {
    match lane {
        Lane::Green => "green",
        Lane::Blue => "blue",
        Lane::Red => "red",
    }
}

/// Les enregistrements d'effet : `0x05…` (Filter) et `0x06…` (les autres effets).
fn is_effect_record(kind: u32) -> bool {
    matches!(kind >> 24, 0x05 | 0x06)
}

/// L'effet du format natif qui correspond à un enregistrement d'effet.
fn native_effect(kind: u32) -> Option<&'static str> {
    match kind {
        0x05FF_FFFF => Some("filter"),
        0x0600_0000 => Some("beatroll"),
        0x0600_0009 => Some("delay"),
        _ => None,
    }
}

/// Un scratch qui commence dans sa Zone de scratch, fin comprise, mais finit après elle étend
/// la Zone jusqu'à sa fin (un débordement d'arrondi, que des Charts réels contiennent). La
/// Zone est étendue jusqu'à la fin du Chart Event, même pour un scratch ponctuel.
fn extend_scratch_zones(
    zones: &mut [ZoneJson],
    scratches: &[(&str, &ChartEvent, Option<i64>)],
    report: &mut ImportReport,
    label: &dyn Fn(usize) -> String,
) {
    for &(lane, r, held_end) in scratches {
        let of_lane = |z: &&mut ZoneJson| z.kind == "scratch" && z.lane == lane;
        let inside = |z: &ZoneJson| {
            z.start_us <= r.start_us
                && r.start_us < z.end_us
                && held_end.is_none_or(|end| end <= z.end_us)
        };
        if zones.iter_mut().filter(of_lane).any(|z| inside(z)) {
            continue;
        }
        let zone = zones
            .iter_mut()
            .filter(of_lane)
            .find(|z| z.start_us <= r.start_us && r.start_us <= z.end_us);
        if let Some(zone) = zone {
            if r.end_us > zone.end_us {
                report.warnings.push(format!(
                    "{} : Zone de scratch étendue de {} µs pour couvrir le scratch",
                    label(r.index),
                    r.end_us - zone.end_us
                ));
                zone.end_us = r.end_us;
            }
        }
    }
}

/// Seul un tap red peut coïncider avec un scratch (engine.md §7.2) ; des Charts réels en ont
/// pourtant d'autres. Un tap green ou blue au même temps qu'un scratch est écarté, et le
/// rapport le signale. `origins` suit `notes`.
fn discard_taps_on_scratches(
    notes: &mut Vec<NoteJson>,
    origins: &mut Vec<usize>,
    report: &mut ImportReport,
    label: &dyn Fn(usize) -> String,
) {
    let on_scratch = |n: &NoteJson| {
        n.kind == "tap"
            && n.lane != Some("red")
            && notes
                .iter()
                .any(|o| o.kind == "scratch" && o.start_us == n.start_us)
    };
    let discard: Vec<bool> = notes.iter().map(on_scratch).collect();
    for (i, n) in notes.iter().enumerate().filter(|&(i, _)| discard[i]) {
        report.warnings.push(format!(
            "{} : tap {} écarté, il coïncide avec un scratch",
            label(origins[i]),
            n.lane.unwrap_or("")
        ));
    }
    let mut keep = discard.iter().map(|d| !d);
    notes.retain(|_| keep.next().unwrap_or(true));
    let mut keep = discard.iter().map(|d| !d);
    origins.retain(|_| keep.next().unwrap_or(true));
}

/// Convertit des Chart Events en Chart JSON validé pour un Mix de `mix_frames` frames.
///
/// `sample_lanes[i]` est la Lane du sample `i` (`None` : inconnue). `file` ne sert
/// qu'aux messages.
pub fn convert(
    chart: &ChartEvents,
    file: &Path,
    sample_lanes: &[Option<Lane>],
    mix_frames: usize,
) -> Result<ChartImport, ChartImportError> {
    convert_labelled(chart, file, sample_lanes, mix_frames, &|i| {
        format!("enregistrement {i}")
    })
}

/// Comme [`convert`] ; les avertissements désignent l'enregistrement `i` par `label(i)`, pour
/// une source qui les nomme autrement (l'import MIDI).
pub fn convert_labelled(
    chart: &ChartEvents,
    file: &Path,
    sample_lanes: &[Option<Lane>],
    mix_frames: usize,
    label: &dyn Fn(usize) -> String,
) -> Result<ChartImport, ChartImportError> {
    let mut report = ImportReport::default();
    // Les enregistrements d'effet repris par une Zone d'effets ne sont pas « ignorés ».
    let mut consumed = vec![false; chart.events.len()];
    // Pour chaque élément du Chart, le Chart Event d'où il vient.
    let mut origins: [Vec<usize>; 3] = Default::default();
    let mut markers = Vec::new();
    let mut sections = 0;
    let mut notes = Vec::new();
    let mut zones = Vec::new();
    let mut scratches: Vec<(&str, &ChartEvent, Option<i64>)> = Vec::new();
    // Au-delà de 1/16 de mesure, un tap ou un scratch est une Note tenue (engine.md §7.2). Les durées
    // sont comparées en µs entières, comme celles des enregistrements.
    let held_threshold_us = (chart.measure_us() / 16.0).round() as i64;
    let note = |kind, r: &ChartEvent| NoteJson {
        kind,
        lane: None,
        direction: None,
        target: None,
        start_us: r.start_us,
        end_us: None,
    };
    let held = |r: &ChartEvent| (r.length_us > held_threshold_us).then_some(r.end_us);
    let crossfade = |target, r: &ChartEvent| NoteJson {
        target: Some(target),
        ..note("crossfade", r)
    };
    for r in &chart.events {
        match r.kind {
            TEMPO_KIND => {
                origins[MARKERS].push(r.index);
                markers.push(MarkerJson {
                    kind: "tempo",
                    start_us: r.start_us,
                    beat_us: Some(r.data),
                    name: None,
                });
            }
            SECTION_KIND => {
                sections += 1;
                // Un nom illisible ou vide est remplacé par le numéro de la Section.
                let name = chart
                    .string(r.data)
                    .filter(|n| !n.trim().is_empty())
                    .unwrap_or_else(|| format!("Section {sections}"));
                origins[MARKERS].push(r.index);
                markers.push(MarkerJson {
                    kind: "section",
                    start_us: r.start_us,
                    beat_us: None,
                    name: Some(name),
                });
            }
            9..=11 => {
                let target = match r.kind {
                    9 => "blue",
                    10 => "centre",
                    _ => "green",
                };
                origins[NOTES].push(r.index);
                notes.push(crossfade(target, r));
            }
            0..=2 => {
                let lane = match r.kind {
                    0 => "green",
                    1 => "blue",
                    _ => "red",
                };
                origins[NOTES].push(r.index);
                notes.push(NoteJson {
                    lane: Some(lane),
                    end_us: held(r),
                    ..note("tap", r)
                });
            }
            3..=8 => {
                let lane = if r.kind % 2 == 1 { "green" } else { "blue" };
                let direction = match r.kind {
                    3 | 4 => "up",
                    5 | 6 => "down",
                    _ => "any",
                };
                scratches.push((lane, r, held(r)));
                origins[NOTES].push(r.index);
                notes.push(NoteJson {
                    lane: Some(lane),
                    direction: Some(direction),
                    end_us: held(r),
                    ..note("scratch", r)
                });
            }
            27..=29 => {
                let target = match r.kind {
                    27 => "green",
                    28 => "blue",
                    _ => "centre",
                };
                origins[NOTES].push(r.index);
                notes.push(NoteJson {
                    target: Some(target),
                    ..note("spike", r)
                });
            }
            // Repères freestyle : ils peuvent déborder de leur Zone 17, et des Charts réels en ont.
            31 | 32 => {
                let target = if r.kind == 31 { "green" } else { "blue" };
                origins[NOTES].push(r.index);
                notes.push(NoteJson {
                    target: Some(target),
                    end_us: held(r),
                    ..note("freestyle", r)
                });
            }
            20 | 21 | 15 | 23 | 17 => {
                let (kind, lane) = match r.kind {
                    20 => ("scratch", "green"),
                    21 => ("scratch", "blue"),
                    15 => ("euphoria", "red"),
                    17 => ("freestyle-crossfade", "red"),
                    _ => ("forced-centre", "red"),
                };
                origins[ZONES].push(r.index);
                zones.push(zone(kind, lane, r));
            }
            16 => {
                let lane = sample_lanes.get(r.data as usize).copied().flatten();
                match lane {
                    Some(lane) => {
                        origins[ZONES].push(r.index);
                        zones.push(ZoneJson {
                            sample: Some(r.data + 1),
                            ..zone("sample", lane_name(lane), r)
                        });
                    }
                    None => report.discarded_sample_zones += 1,
                }
            }
            12..=14 | 22 => {
                let lane = match r.kind {
                    12 => "green",
                    13 => "blue",
                    14 => "red",
                    _ => "all",
                };
                // L'effet est l'enregistrement d'effet au même temps et de même longueur.
                let parallel = chart.events.iter().find(|e| {
                    is_effect_record(e.kind)
                        && e.start_us == r.start_us
                        && e.length_us == r.length_us
                });
                if let Some(e) = parallel {
                    consumed[e.index] = true;
                }
                let effect = match parallel.map(|e| (e.kind, native_effect(e.kind))) {
                    Some((_, Some(effect))) => effect,
                    Some((kind, None)) => {
                        report.warnings.push(format!(
                            "{} : effet {kind:#010x} non implémenté, importé en filter",
                            label(r.index)
                        ));
                        "filter"
                    }
                    None => {
                        report.warnings.push(format!(
                            "{} : Zone d'effets sans enregistrement d'effet, importée en filter",
                            label(r.index)
                        ));
                        "filter"
                    }
                };
                origins[ZONES].push(r.index);
                zones.push(ZoneJson {
                    effect: Some(effect),
                    ..zone("fx", lane, r)
                });
            }
            // Comptés après la boucle : une Zone d'effets plus loin peut encore les reprendre.
            kind if is_effect_record(kind) => {}
            kind => *report.ignored.entry(kind).or_default() += 1,
        }
    }
    extend_scratch_zones(&mut zones, &scratches, &mut report, label);
    discard_taps_on_scratches(&mut notes, &mut origins[NOTES], &mut report, label);
    for r in &chart.events {
        if is_effect_record(r.kind) && !consumed[r.index] {
            *report.ignored.entry(r.kind).or_default() += 1;
        }
    }
    let json = serde_json::to_string_pretty(&ChartJson {
        format: 1,
        markers,
        notes,
        zones,
    })
    .expect("le Chart produit est sérialisable");
    // Le Chart produit doit passer la validation du format natif.
    if let Err(e) = validate_chart(&json, mix_frames) {
        let origin = |item: ChartItem, i: usize| {
            let array = match item {
                ChartItem::Marker => MARKERS,
                ChartItem::Note => NOTES,
                ChartItem::Zone => ZONES,
            };
            origins[array][i]
        };
        // Sans élément en cause, c'est le document entier : rapporté au premier enregistrement.
        let (index, other) = match e.item {
            Some((item, i)) => (origin(item, i), e.other.map(|o| origin(item, o))),
            None => (0, None),
        };
        return Err(ChartImportError {
            file: file.to_path_buf(),
            index,
            other,
            rule: e.to_string(),
        });
    }
    Ok(ChartImport { json, report })
}
