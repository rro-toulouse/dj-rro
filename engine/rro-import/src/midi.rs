//! Chart charté dans REAPER (fichier MIDI standard) vers Chart JSON (`docs/import/midi.md`).
//!
//! Le MIDI est traduit en Chart Events ([`ChartEvents`]) : un numéro de note est un numéro de
//! la table MIDI de dj-rro, puis la conversion et les corrections de [`crate::chart`]
//! s'appliquent telles quelles.

use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};

use rro_adapters::{chart_file_name, NativeMixSource, SymphoniaDecoder};
use rro_core::ports::MixSource;
use rro_core::{Difficulty, Lane};

use crate::chart::{convert_labelled, ChartEvent, ChartEvents, ChartImport, StringTable};
use crate::error::ImportError;

/// Type du Marker de tempo : la donnée est la durée d'une noire, en µs.
const TEMPO_KIND: u32 = 0x0B00_0001;
/// Type de la Section : la donnée pointe son nom dans la table de chaînes.
const SECTION_KIND: u32 = 0x09FF_FFFF;
/// Note de la Zone de sample : la vélocité est le numéro du sample, le canal sa Lane.
const SAMPLE_NOTE: u8 = 16;
/// Notes des Zones d'effets (vert, bleu, rouge, toutes Lanes) : la vélocité choisit l'effet.
const FX_NOTES: [u8; 4] = [12, 13, 14, 22];
/// Méta-événements qui posent une Section : texte et marqueur.
const TEXT_META: [u8; 2] = [0x01, 0x06];
/// Tempo MIDI sans événement de tempo : 120 BPM.
const DEFAULT_TEMPO_US: u32 = 500_000;

/// Fichier MIDI refusé : le fichier et la raison.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MidiChartError {
    pub file: PathBuf,
    pub reason: String,
}

impl fmt::Display for MidiChartError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} : {}", self.file.display(), self.reason)
    }
}

impl std::error::Error for MidiChartError {}

/// Un événement MIDI utile, à son tick absolu.
#[derive(Debug, Clone)]
enum Event {
    NoteOn {
        channel: u8,
        note: u8,
        velocity: u8,
    },
    NoteOff {
        channel: u8,
        note: u8,
    },
    Tempo(u32),
    /// Texte ou marqueur : le nom d'une Section.
    Text(Vec<u8>),
}

/// Un fichier MIDI lu : ticks par noire et événements triés par tick (ordre des pistes, puis
/// ordre dans la piste, à tick égal).
struct Smf {
    ppq: u32,
    events: Vec<(u64, Event)>,
}

/// Lecteur d'octets d'un fichier MIDI ; ses erreurs nomment l'octet.
struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], String> {
        let end = self.at.checked_add(n).filter(|&e| e <= self.bytes.len());
        let end =
            end.ok_or_else(|| format!("fichier tronqué à l'octet {:#x}", self.bytes.len()))?;
        let out = &self.bytes[self.at..end];
        self.at = end;
        Ok(out)
    }

    fn u8(&mut self) -> Result<u8, String> {
        Ok(self.take(1)?[0])
    }

    fn u16(&mut self) -> Result<u16, String> {
        Ok(u16::from_be_bytes(self.take(2)?.try_into().unwrap()))
    }

    fn u32(&mut self) -> Result<u32, String> {
        Ok(u32::from_be_bytes(self.take(4)?.try_into().unwrap()))
    }

    /// Quantité de longueur variable : 7 bits par octet, au plus 4 octets.
    fn vlq(&mut self) -> Result<u32, String> {
        let mut v = 0u32;
        for _ in 0..4 {
            let b = self.u8()?;
            v = (v << 7) | u32::from(b & 0x7F);
            if b & 0x80 == 0 {
                return Ok(v);
            }
        }
        Err(format!(
            "octet {:#x} : quantité de longueur variable de plus de 4 octets",
            self.at
        ))
    }
}

fn read_smf(bytes: &[u8]) -> Result<Smf, String> {
    let mut r = Reader { bytes, at: 0 };
    if r.take(4)? != b"MThd" {
        return Err("pas un fichier MIDI standard (en-tête MThd attendu)".into());
    }
    let header_len = r.u32()? as usize;
    let header_start = r.at;
    let format = r.u16()?;
    let tracks = r.u16()?;
    let division = r.u16()?;
    if format > 1 {
        return Err(format!("format MIDI {format} non pris en charge (0 ou 1)"));
    }
    if division & 0x8000 != 0 || division == 0 {
        return Err(
            "division temporelle SMPTE non prise en charge (ticks par noire attendus)".into(),
        );
    }
    r.at = header_start;
    r.take(header_len)?;
    let mut events: Vec<(u64, usize, Event)> = Vec::new();
    for _ in 0..tracks {
        // Les blocs inconnus sont sautés, comme le veut la norme.
        loop {
            let id = r.take(4)?;
            let len = r.u32()? as usize;
            if id == b"MTrk" {
                let data = r.take(len)?;
                read_track(data, r.at - len, &mut events)?;
                break;
            }
            r.take(len)?;
        }
    }
    events.sort_by_key(|&(tick, order, _)| (tick, order));
    Ok(Smf {
        ppq: u32::from(division),
        events: events.into_iter().map(|(t, _, e)| (t, e)).collect(),
    })
}

/// Lit une piste dont les données commencent à l'octet `offset` du fichier.
fn read_track(
    data: &[u8],
    offset: usize,
    events: &mut Vec<(u64, usize, Event)>,
) -> Result<(), String> {
    let mut r = Reader { bytes: data, at: 0 };
    let mut tick = 0u64;
    let mut running: Option<u8> = None;
    let at = |r: &Reader| offset + r.at;
    while r.at < data.len() {
        tick += u64::from(r.vlq()?);
        let mut status = r.u8()?;
        let mut first = None;
        if status < 0x80 {
            // Running status : l'octet lu est la première donnée.
            first = Some(status);
            status = running
                .ok_or_else(|| format!("octet {:#x} : donnée sans octet de statut", at(&r) - 1))?;
        }
        let mut data_byte = |r: &mut Reader| match first.take() {
            Some(b) => Ok(b),
            None => r.u8(),
        };
        let order = events.len();
        match status {
            0xFF => {
                let kind = r.u8()?;
                let len = r.vlq()? as usize;
                let payload = r.take(len)?;
                if kind == 0x51 && len == 3 {
                    let us = u32::from_be_bytes([0, payload[0], payload[1], payload[2]]);
                    events.push((tick, order, Event::Tempo(us)));
                }
                if TEXT_META.contains(&kind) {
                    events.push((tick, order, Event::Text(payload.to_vec())));
                }
                if kind == 0x2F {
                    break;
                }
            }
            0xF0 | 0xF7 => {
                let len = r.vlq()? as usize;
                r.take(len)?;
            }
            0x80..=0xEF => {
                running = Some(status);
                let channel = status & 0x0F;
                let a = data_byte(&mut r)?;
                match status & 0xF0 {
                    0xC0 | 0xD0 => {}
                    kind => {
                        let b = data_byte(&mut r)?;
                        match (kind, b) {
                            (0x90, 0) | (0x80, _) => {
                                events.push((tick, order, Event::NoteOff { channel, note: a }))
                            }
                            (0x90, velocity) => events.push((
                                tick,
                                order,
                                Event::NoteOn {
                                    channel,
                                    note: a,
                                    velocity,
                                },
                            )),
                            _ => {}
                        }
                    }
                }
            }
            _ => {
                return Err(format!(
                    "octet {:#x} : statut {status:#04x} inattendu",
                    at(&r) - 1
                ))
            }
        }
    }
    Ok(())
}

/// Convertit les ticks en µs selon la carte des tempos.
struct TempoMap {
    ppq: f64,
    /// (tick, µs à ce tick, µs par noire), triés par tick ; le premier est au tick 0.
    changes: Vec<(u64, f64, u32)>,
}

impl TempoMap {
    fn new(smf: &Smf) -> Self {
        let ppq = f64::from(smf.ppq);
        let mut changes: Vec<(u64, f64, u32)> = vec![(0, 0.0, DEFAULT_TEMPO_US)];
        for (tick, event) in &smf.events {
            if let Event::Tempo(us) = *event {
                let &(t0, us0, tempo) = changes.last().unwrap();
                let at = us0 + (tick - t0) as f64 * f64::from(tempo) / ppq;
                if *tick == t0 {
                    changes.pop();
                }
                changes.push((*tick, at, us));
            }
        }
        Self { ppq, changes }
    }

    fn us(&self, tick: u64) -> f64 {
        let &(t0, us0, tempo) = self.changes.iter().rev().find(|c| c.0 <= tick).unwrap();
        us0 + (tick - t0) as f64 * f64::from(tempo) / self.ppq
    }
}

/// Le type d'effet que choisit la vélocité d'une Zone d'effets : 1 Filter, 2 à 11 les effets
/// `0x06000000` à `0x06000009` (engine.md §5) ; une autre vélocité n'en choisit aucun.
fn effect_kind(velocity: u8) -> Option<u32> {
    match velocity {
        1 => Some(0x05FF_FFFF),
        2..=11 => Some(0x0600_0000 + u32::from(velocity - 2)),
        _ => None,
    }
}

/// La Lane d'un sample, d'après le canal MIDI de sa note (0 à 2, affichés 1 à 3).
fn sample_lane(channel: u8) -> Option<Lane> {
    match channel {
        0 => Some(Lane::Green),
        1 => Some(Lane::Blue),
        2 => Some(Lane::Red),
        _ => None,
    }
}

/// Le MIDI traduit en Chart Events : les Chart Events, ce que désigne chacun, et la Lane des
/// samples.
struct MidiChart {
    chart: ChartEvents,
    labels: Vec<String>,
    sample_lanes: Vec<Option<Lane>>,
}

/// Traduit un MIDI lu en Chart Events.
fn to_chart_events(smf: &Smf) -> Result<MidiChart, String> {
    let tempo = TempoMap::new(smf);
    // Une mesure de 4/4, comme dans le Chart : le format MIDI ne compte qu'en noires.
    let where_ = |tick: u64| {
        let ppq = u64::from(smf.ppq);
        format!(
            "au tick {tick} (mesure {}, temps {})",
            tick / (4 * ppq) + 1,
            tick % (4 * ppq) / ppq + 1
        )
    };
    let mut events = Vec::new();
    let mut labels = Vec::new();
    let mut push = |kind: u32, start: u64, end: u64, data: u32, label: String| {
        let (s, e) = (tempo.us(start), tempo.us(end));
        events.push(ChartEvent {
            index: events.len(),
            kind,
            start_us: s.round() as i64,
            length_us: (e - s).round() as i64,
            end_us: e.round() as i64,
            data,
        });
        labels.push(label);
    };
    // L'amorce : un tempo au tick 0 que le tempo suivant reprend à l'identique, avant toute note
    // et toute Section. Elle cale le premier temps du Chart hors de zéro (`chart-to-midi`) et ne
    // fait pas de Marker.
    let first_event = smf
        .events
        .iter()
        .find(|(_, e)| matches!(e, Event::NoteOn { .. } | Event::Text(_)))
        .map(|&(tick, _)| tick);
    let lead_in = match tempo.changes.as_slice() {
        [(0, _, a), (next, _, b), ..] => a == b && first_event.is_none_or(|t| t >= *next),
        _ => false,
    };
    for &(tick, _, beat_us) in tempo.changes.iter().skip(usize::from(lead_in)) {
        push(
            TEMPO_KIND,
            tick,
            tick,
            beat_us,
            format!("tempo {}", where_(tick)),
        );
    }
    // La table de chaînes ; la donnée d'une Section y est complétée à la fin.
    let mut strings = Vec::new();
    let mut sections = Vec::new();
    // Les notes ouvertes, par (canal, note) : tick et vélocité, la plus ancienne d'abord.
    let mut open: Vec<((u8, u8), u64, u8)> = Vec::new();
    let mut notes: Vec<(u64, u64, u8, u8, u8)> = Vec::new();
    for (tick, event) in &smf.events {
        match event {
            Event::NoteOn {
                channel,
                note,
                velocity,
            } => open.push(((*channel, *note), *tick, *velocity)),
            Event::NoteOff { channel, note } => {
                if let Some(i) = open.iter().position(|o| o.0 == (*channel, *note)) {
                    let (_, start, velocity) = open.remove(i);
                    notes.push((start, *tick, *note, *channel, velocity));
                }
            }
            Event::Text(text) => {
                sections.push((
                    *tick,
                    strings.len() as u32,
                    String::from_utf8_lossy(text).into_owned(),
                ));
                strings.extend(text);
                strings.push(0);
            }
            Event::Tempo(_) => {}
        }
    }
    if let Some(&((_, note), tick, _)) = open.first() {
        return Err(format!(
            "note {note} {} : sans fin (note-off manquant)",
            where_(tick)
        ));
    }
    for &(tick, offset, ref name) in &sections {
        push(
            SECTION_KIND,
            tick,
            tick,
            offset,
            format!("section « {name} » {}", where_(tick)),
        );
    }
    notes.sort_by_key(|n| n.0);
    let mut sample_lanes: Vec<Option<Lane>> = Vec::new();
    // Au-delà de 1/16 de mesure (un quart de noire), un tap, un scratch ou un repère freestyle est
    // une Note tenue : la durée se compte en ticks, quel que soit le tempo. Une Note plus courte
    // est ramenée à un point.
    let held_ticks = u64::from(smf.ppq) / 4;
    for (start, mut end, note, channel, velocity) in notes {
        if matches!(note, 0..=8 | 31 | 32) && end - start <= held_ticks {
            end = start;
        }
        let label = format!("note {note} {}", where_(start));
        let mut data = 0;
        if note == SAMPLE_NOTE {
            let lane = sample_lane(channel).ok_or_else(|| {
                format!(
                    "{label} : canal {}, 1 à 3 attendu (Green, Blue, Red)",
                    channel + 1
                )
            })?;
            let i = usize::from(velocity - 1);
            if sample_lanes.len() <= i {
                sample_lanes.resize(i + 1, None);
            }
            match sample_lanes[i] {
                Some(other) if other != lane => {
                    return Err(format!(
                        "{label} : sample {velocity} sur la Lane {lane:?}, déjà visé sur la Lane {other:?}"
                    ))
                }
                _ => sample_lanes[i] = Some(lane),
            }
            data = u32::from(velocity - 1);
        }
        if FX_NOTES.contains(&note) {
            if let Some(kind) = effect_kind(velocity) {
                push(kind, start, end, 0, label.clone());
            }
        }
        push(u32::from(note), start, end, data, label);
    }
    // Les Notes ponctuelles sont déjà ramenées à un point : un BPM infini met le seuil des Notes
    // tenues de la conversion à zéro, et toute durée restante fait une Note tenue.
    Ok(MidiChart {
        chart: ChartEvents::new(events, StringTable::utf8(strings), f32::INFINITY),
        labels,
        sample_lanes,
    })
}

/// Convertit un Chart MIDI en Chart JSON validé pour un Mix de `mix_frames` frames. `file` ne
/// sert qu'aux messages.
pub fn convert_midi(
    bytes: &[u8],
    file: &Path,
    mix_frames: usize,
) -> Result<ChartImport, MidiChartError> {
    let error = |reason: String| MidiChartError {
        file: file.to_path_buf(),
        reason,
    };
    let smf = read_smf(bytes).map_err(error)?;
    let midi = to_chart_events(&smf).map_err(error)?;
    let label = |i: usize| midi.labels[i].clone();
    convert_labelled(&midi.chart, file, &midi.sample_lanes, mix_frames, &label).map_err(|e| {
        let mut reason = format!("{} : {}", label(e.index), e.rule);
        if let Some(other) = e.other {
            reason.push_str(&format!(" (l'autre élément : {})", label(other)));
        }
        error(reason)
    })
}

/// Convertit le Chart MIDI `midi` en `chart_<diff>.json` du Mix natif `mix_dir`, puis recharge
/// le Mix dans cette Difficulté, comme l'import d'un mix original. Un Chart existant n'est
/// remplacé qu'avec `force` ; si le Mix ne se charge pas avec le nouveau Chart, l'ancien est
/// remis en place.
pub fn chart_from_midi(
    midi: &Path,
    mix_dir: &Path,
    difficulty: Difficulty,
    force: bool,
) -> Result<ChartImport, ImportError> {
    let source = NativeMixSource::new(SymphoniaDecoder);
    // Sans Difficulté, le Mix se charge sans Chart : c'est sa durée qu'il faut.
    let frames = source
        .load(mix_dir, None)
        .map_err(|e| {
            ImportError(format!(
                "{} : pas un Mix chargeable : {e:?}",
                mix_dir.display()
            ))
        })?
        .frames();
    let chart = mix_dir.join(chart_file_name(difficulty));
    if chart.exists() && !force {
        return Err(ImportError(format!(
            "{} existe déjà : passez --force pour le remplacer",
            chart.display()
        )));
    }
    let bytes = fs::read(midi).map_err(|e| ImportError(format!("{} : {e}", midi.display())))?;
    let import = convert_midi(&bytes, midi, frames).map_err(|e| ImportError(e.to_string()))?;
    let previous = fs::read(&chart).ok();
    let io = |e: std::io::Error| ImportError(format!("{} : {e}", chart.display()));
    fs::write(&chart, &import.json).map_err(io)?;
    if let Err(e) = source.load(mix_dir, Some(difficulty)) {
        match previous {
            Some(previous) => fs::write(&chart, previous).map_err(io)?,
            None => fs::remove_file(&chart).map_err(io)?,
        }
        return Err(ImportError(format!(
            "le Mix ne se charge pas en {} avec ce Chart : {e:?}",
            difficulty.name()
        )));
    }
    Ok(import)
}
