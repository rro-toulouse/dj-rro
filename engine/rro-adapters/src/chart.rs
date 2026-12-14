//! Chart JSON du format natif (PRD M4) : `chart_<difficulté>.json` à côté de `mix.json`.
//!
//! ```json
//! { "format": 1,
//!   "zones": [ { "type": "scratch", "lane": "green", "start_us": 2000000, "end_us": 6000000 } ] }
//! ```
//!
//! Validation stricte en `format: 1` : un type ou une Lane inconnus sont des erreurs.

use std::fmt;

use rro_core::{
    frames_from_us, us_from_frames, CrossfadeNote, CrossfadeTarget, Difficulty, EffectKind, Lane,
    PlayNote, PlayNoteKind, ScratchDirection, Section, TempoMarker, Timeline, Zone, ZoneKind,
    SAMPLE_RATE,
};
use serde::Deserialize;

/// Seule version du Chart JSON prise en charge.
const FORMAT: u32 = 1;

#[derive(Debug, Deserialize)]
struct ChartJson {
    format: u32,
    #[serde(default)]
    markers: Vec<MarkerJson>,
    #[serde(default)]
    notes: Vec<NoteJson>,
    #[serde(default)]
    zones: Vec<ZoneJson>,
}

#[derive(Debug, Deserialize)]
struct MarkerJson {
    #[serde(rename = "type")]
    kind: String,
    start_us: i64,
    /// `tempo` : distance entre deux temps, en µs.
    beat_us: Option<i64>,
    /// `section` : nom de la Section.
    name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct NoteJson {
    #[serde(rename = "type")]
    kind: String,
    /// `crossfade`, `spike` : `green`, `centre` ou `blue` ; `freestyle` : `green` ou `blue`.
    target: Option<String>,
    /// `tap` : `green`, `blue` ou `red` ; `scratch` : `green` ou `blue`.
    lane: Option<String>,
    /// `scratch` : `up`, `down` ou `any`.
    direction: Option<String>,
    start_us: i64,
    /// Fin d'une Note tenue (`tap`, `scratch`, `freestyle`).
    end_us: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct ZoneJson {
    #[serde(rename = "type")]
    kind: String,
    lane: String,
    start_us: i64,
    end_us: i64,
    /// `fx` : `filter`, `beatroll` ou `delay`.
    effect: Option<String>,
    /// `sample` : numéro du sample, de 1 à 99 (`samples/NN.wav`).
    sample: Option<i64>,
}

/// Deux Zones se gênent si elles se chevauchent et visent la même chose : deux Zones d'effets sur
/// une même Lane (une Zone `all` vise toutes les Lanes), deux Zones de sample sur une même Lane,
/// ou deux Zones du même type sur une même Lane.
fn conflit(a: &Zone, b: &Zone) -> bool {
    if !(a.start < b.end && b.start < a.end) {
        return false;
    }
    match (a.kind, b.kind) {
        (ZoneKind::Effect { all: x, .. }, ZoneKind::Effect { all: y, .. }) => {
            x || y || a.lane == b.lane
        }
        (ZoneKind::Sample(_), ZoneKind::Sample(_)) => a.lane == b.lane,
        (x, y) => x == y && a.lane == b.lane,
    }
}

/// Tableau du Chart JSON où se trouve un élément refusé.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChartItem {
    Marker,
    Note,
    Zone,
}

impl ChartItem {
    /// Le nom du tableau : `marker`, `note` ou `zone`.
    pub fn name(self) -> &'static str {
        match self {
            ChartItem::Marker => "marker",
            ChartItem::Note => "note",
            ChartItem::Zone => "zone",
        }
    }
}

/// Chart refusé par la validation. `item` est absent quand c'est le document entier qui est en
/// cause (JSON illisible, format inconnu).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChartError {
    /// Le tableau et l'index de l'élément refusé.
    pub item: Option<(ChartItem, usize)>,
    /// L'élément du même tableau avec lequel il entre en conflit (même position, chevauchement).
    pub other: Option<usize>,
    /// La règle enfreinte ; elle nomme aussi `other`.
    pub message: String,
}

impl ChartError {
    fn document(message: String) -> Self {
        ChartError {
            item: None,
            other: None,
            message,
        }
    }

    fn at(item: ChartItem, index: usize, message: String) -> Self {
        ChartError {
            item: Some((item, index)),
            other: None,
            message,
        }
    }

    fn with_other(mut self, other: usize) -> Self {
        self.other = Some(other);
        self
    }
}

impl fmt::Display for ChartError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.item {
            Some((item, index)) => write!(f, "{} {index} : {}", item.name(), self.message),
            None => f.write_str(&self.message),
        }
    }
}

impl std::error::Error for ChartError {}

/// Nom du fichier du Chart d'une Difficulté.
pub fn chart_file_name(difficulty: Difficulty) -> String {
    format!("chart_{}.json", difficulty.name())
}

/// Parse et valide un Chart JSON pour un Mix de `mix_frames` frames ; l'erreur nomme le tableau
/// (`marker`, `note`, `zone`) et l'index, pas le fichier.
pub fn parse_chart(texte: &str, mix_frames: usize) -> Result<Timeline, String> {
    validate_chart(texte, mix_frames).map_err(|e| e.to_string())
}

/// Comme [`parse_chart`], avec une erreur structurée : le tableau, l'index et l'élément en
/// conflit, pour qu'un importeur remonte à l'enregistrement d'origine.
pub fn validate_chart(texte: &str, mix_frames: usize) -> Result<Timeline, ChartError> {
    let chart: ChartJson =
        serde_json::from_str(texte).map_err(|e| ChartError::document(e.to_string()))?;
    if chart.format != FORMAT {
        return Err(ChartError::document(format!(
            "format {} non pris en charge (format {FORMAT} attendu)",
            chart.format
        )));
    }
    let duree_us = us_from_frames(mix_frames as i64);
    let dans_le_mix = |start_us: i64| {
        if (0..duree_us).contains(&start_us) {
            Ok(())
        } else {
            Err(format!(
                "start_us ({start_us}) sort de la durée du Mix ({duree_us} µs)"
            ))
        }
    };

    let mut tempo_markers = Vec::new();
    let mut sections = Vec::new();
    for (index, m) in chart.markers.iter().enumerate() {
        let erreur = |message: String| ChartError::at(ChartItem::Marker, index, message);
        dans_le_mix(m.start_us).map_err(erreur)?;
        if let Some(autre) = chart.markers[..index]
            .iter()
            .position(|o| o.kind == m.kind && o.start_us == m.start_us)
        {
            return Err(
                erreur(format!("même position que le marker {autre} ({})", m.kind))
                    .with_other(autre),
            );
        }
        let start = frames_from_us(m.start_us);
        match m.kind.as_str() {
            "tempo" => {
                let beat_us = m.beat_us.unwrap_or(0);
                if beat_us <= 0 {
                    return Err(erreur(format!("beat_us doit être > 0 ({beat_us})")));
                }
                tempo_markers.push(TempoMarker {
                    start,
                    beat_frames: beat_us as f64 * f64::from(SAMPLE_RATE) / 1_000_000.0,
                });
            }
            "section" => {
                let name = m.name.clone().unwrap_or_default();
                if name.trim().is_empty() {
                    return Err(erreur("une Section doit avoir un nom".to_string()));
                }
                sections.push(Section { start, name });
            }
            autre => return Err(erreur(format!("type « {autre} » inconnu"))),
        }
    }

    let mut zones: Vec<Zone> = Vec::with_capacity(chart.zones.len());
    for (index, z) in chart.zones.iter().enumerate() {
        let erreur = |message: String| ChartError::at(ChartItem::Zone, index, message);
        let all = z.lane == "all";
        if all && z.kind != "fx" {
            return Err(erreur(format!(
                "la Lane all est réservée aux Zones fx, pas à une Zone {}",
                z.kind
            )));
        }
        let kind = match z.kind.as_str() {
            "scratch" => ZoneKind::Scratch,
            "forced-centre" => ZoneKind::ForcedCentre,
            "euphoria" => ZoneKind::Euphoria,
            "freestyle-crossfade" => ZoneKind::FreestyleCrossfade,
            "fx" => {
                let effect = match z.effect.as_deref() {
                    Some("filter") => EffectKind::Filter,
                    Some("beatroll") => EffectKind::BeatRoll,
                    Some("delay") => EffectKind::Delay,
                    autre => {
                        return Err(erreur(format!(
                            "effet « {} » inconnu (filter, beatroll ou delay)",
                            autre.unwrap_or("")
                        )))
                    }
                };
                ZoneKind::Effect { effect, all }
            }
            "sample" => match z.sample {
                Some(n) if (1..=99).contains(&n) => ZoneKind::Sample(n as u8),
                Some(n) => return Err(erreur(format!("numéro de sample {n} hors de 1 à 99"))),
                None => return Err(erreur("une Zone sample doit donner son sample".to_string())),
            },
            autre => return Err(erreur(format!("type « {autre} » inconnu"))),
        };
        let lane = match z.lane.as_str() {
            "green" => Lane::Green,
            "blue" => Lane::Blue,
            "red" | "all" => Lane::Red,
            autre => return Err(erreur(format!("Lane « {autre} » inconnue"))),
        };
        if kind == ZoneKind::Scratch && lane == Lane::Red {
            return Err(erreur(
                "une Scratch Zone ne peut pas être sur la Lane red (pas de Deck)".to_string(),
            ));
        }
        if matches!(
            kind,
            ZoneKind::ForcedCentre | ZoneKind::Euphoria | ZoneKind::FreestyleCrossfade
        ) && lane != Lane::Red
        {
            return Err(erreur(format!(
                "une Zone {} doit être sur la Lane red (elle ne concerne aucun Deck)",
                z.kind
            )));
        }
        if z.start_us >= z.end_us {
            return Err(erreur(format!(
                "start_us ({}) doit précéder end_us ({})",
                z.start_us, z.end_us
            )));
        }
        if z.start_us < 0 || z.end_us > duree_us {
            return Err(erreur(format!(
                "[{} ; {}] µs sort de la durée du Mix ({duree_us} µs)",
                z.start_us, z.end_us
            )));
        }
        let zone = Zone {
            kind,
            lane,
            start: frames_from_us(z.start_us),
            end: frames_from_us(z.end_us),
        };
        if let Some(autre) = zones.iter().position(|o| conflit(o, &zone)) {
            return Err(
                erreur(format!("chevauche la zone {autre} sur la Lane {}", z.lane))
                    .with_other(autre),
            );
        }
        zones.push(zone);
    }
    let mut crossfade_notes = Vec::new();
    let mut play_notes = Vec::new();
    for (index, n) in chart.notes.iter().enumerate() {
        let erreur = |message: String| ChartError::at(ChartItem::Note, index, message);
        let target = || match n.target.as_deref() {
            Some("green") => Ok(CrossfadeTarget::Green),
            Some("centre") => Ok(CrossfadeTarget::Centre),
            Some("blue") => Ok(CrossfadeTarget::Blue),
            autre => Err(erreur(format!(
                "cible « {} » inconnue (green, centre ou blue)",
                autre.unwrap_or("")
            ))),
        };
        let lane = || match n.lane.as_deref() {
            Some("green") => Ok(Lane::Green),
            Some("blue") => Ok(Lane::Blue),
            Some("red") => Ok(Lane::Red),
            autre => Err(erreur(format!(
                "Lane « {} » inconnue pour une note {}",
                autre.unwrap_or(""),
                n.kind
            ))),
        };
        dans_le_mix(n.start_us).map_err(erreur)?;
        if n.end_us.is_some() && matches!(n.kind.as_str(), "crossfade" | "spike") {
            return Err(erreur(format!(
                "une note {} ne peut pas être tenue (end_us)",
                n.kind
            )));
        }
        let start = frames_from_us(n.start_us);
        let kind = match n.kind.as_str() {
            "crossfade" => {
                let target = target()?;
                if let Some(autre) = chart.notes[..index]
                    .iter()
                    .position(|o| o.kind == n.kind && o.start_us == n.start_us)
                {
                    return Err(
                        erreur(format!("même position que la note {autre}")).with_other(autre)
                    );
                }
                crossfade_notes.push(CrossfadeNote { start, target });
                continue;
            }
            "tap" => PlayNoteKind::Tap(lane()?),
            "scratch" => {
                let direction = match n.direction.as_deref() {
                    Some("up") => ScratchDirection::Up,
                    Some("down") => ScratchDirection::Down,
                    Some("any") => ScratchDirection::Any,
                    autre => {
                        return Err(erreur(format!(
                            "direction « {} » inconnue (up, down ou any)",
                            autre.unwrap_or("")
                        )))
                    }
                };
                // Un scratch Red est refusé par la règle des Zones : aucune Scratch Zone n'est Red.
                PlayNoteKind::Scratch {
                    lane: lane()?,
                    direction,
                }
            }
            "spike" => PlayNoteKind::Spike(target()?),
            "freestyle" => match n.target.as_deref() {
                Some("green") => PlayNoteKind::FreestyleCue(CrossfadeTarget::Green),
                Some("blue") => PlayNoteKind::FreestyleCue(CrossfadeTarget::Blue),
                autre => {
                    return Err(erreur(format!(
                        "cible « {} » inconnue pour un repère freestyle (green ou blue)",
                        autre.unwrap_or("")
                    )))
                }
            },
            autre => return Err(erreur(format!("type « {autre} » inconnu"))),
        };
        let end = match n.end_us {
            None => None,
            Some(end_us) if end_us <= n.start_us => {
                return Err(erreur(format!(
                    "end_us ({end_us}) doit suivre start_us ({})",
                    n.start_us
                )))
            }
            Some(end_us) if end_us > duree_us => {
                return Err(erreur(format!(
                    "end_us ({end_us}) sort de la durée du Mix ({duree_us} µs)"
                )))
            }
            Some(end_us) => Some(frames_from_us(end_us)),
        };
        if let PlayNoteKind::Scratch { lane, .. } = kind {
            let dans_une_zone = zones.iter().any(|z| {
                z.kind == ZoneKind::Scratch
                    && z.lane == lane
                    && z.contains(start)
                    && end.is_none_or(|end| end <= z.end)
            });
            if !dans_une_zone {
                return Err(erreur(format!(
                    "une note scratch doit tomber dans une Zone de scratch de sa Lane ({})",
                    n.lane.as_deref().unwrap_or("")
                )));
            }
        }
        // Deux Notes de jeu du même type, à la même position, sur la même Lane ou la même cible.
        if let Some(autre) = chart.notes[..index].iter().position(|o| {
            o.kind == n.kind && o.start_us == n.start_us && o.lane == n.lane && o.target == n.target
        }) {
            return Err(erreur(format!("même position que la note {autre}")).with_other(autre));
        }
        // Seul un tap Red peut coïncider avec un scratch (engine.md §7.2).
        let tap_hors_red = |o: &NoteJson| o.kind == "tap" && o.lane.as_deref() != Some("red");
        if let Some(autre) = chart.notes[..index].iter().position(|o| {
            o.start_us == n.start_us
                && ((n.kind == "scratch" && tap_hors_red(o))
                    || (o.kind == "scratch" && tap_hors_red(n)))
        }) {
            return Err(erreur(format!(
                "coïncide avec la note {autre} : seul un tap red peut coïncider avec un scratch"
            ))
            .with_other(autre));
        }
        play_notes.push(PlayNote { kind, start, end });
    }
    Ok(Timeline::new(zones)
        .with_tempo_markers(tempo_markers)
        .with_sections(sections)
        .with_crossfade_notes(crossfade_notes)
        .with_play_notes(play_notes))
}
