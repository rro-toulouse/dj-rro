//! Tableaux et tampons de taille fixe de la façade (PRD M13), lus par la page dans la mémoire du
//! WASM. Leur disposition est décrite dans `docs/web/page.md` et vérifiée des deux côtés
//! (`tests/disposition.rs`, `web/tests/format-page.test.ts`).
//!
//! Aucun entier 64 bits, comme dans `rro-web` : les frames et le score sont des `f64`, exacts
//! jusqu'à 2^53. Lanes, cibles et Zones ont les codes des Engine Events (`docs/web/files-moteur.md`).

use rro_core::{
    CrossfadeTarget, CrossfaderZone, EffectKind, EngineEvent, EngineEventKind, Lane, PlatterMotion,
    ScratchDirection, Section, TempoMarker, Zone, ZoneKind,
};
use rro_judge::{EuphoriaPhrase, JudgeCommand, JudgeResult, JudgeResultKind, Note, NoteKind};

/// `kind` des Notes.
pub const NOTE_CROSSFADE: u32 = 1;
pub const NOTE_TAP: u32 = 2;
pub const NOTE_SCRATCH: u32 = 3;
pub const NOTE_SPIKE: u32 = 4;
pub const NOTE_FREESTYLE: u32 = 5;

/// Lanes, comme dans les Engine Events.
pub const LANE_GREEN: u32 = 0;
pub const LANE_BLUE: u32 = 1;
pub const LANE_RED: u32 = 2;

/// Directions d'un scratch.
pub const DIRECTION_UP: u32 = 0;
pub const DIRECTION_DOWN: u32 = 1;
pub const DIRECTION_ANY: u32 = 2;

/// Cibles d'un crossfade, d'un spike ou d'un repère freestyle, comme les zones du Crossfader.
pub const TARGET_GREEN: u32 = 0;
pub const TARGET_CENTRE: u32 = 1;
pub const TARGET_BLUE: u32 = 2;

/// `kind` des Markers.
pub const MARKER_TEMPO: u32 = 1;
pub const MARKER_SECTION: u32 = 2;

/// `kind` des résultats.
pub const RESULT_PERFECT: u32 = 1;
pub const RESULT_GOOD: u32 = 2;
pub const RESULT_MISS: u32 = 3;
pub const RESULT_STRAY: u32 = 4;
pub const RESULT_HOLD_COMPLETE: u32 = 5;
pub const RESULT_HOLD_BROKEN: u32 = 6;

/// `euphoria_phrase` de l'état : l'Euphoria Phrase en cours.
pub const PHRASE_HORS: u32 = 0;
pub const PHRASE_EN_COURS: u32 = 1;
pub const PHRASE_RATEE: u32 = 2;

/// `kind` des commandes du Judge : les codes des commandes du moteur (`rro-web`), que la page
/// lui transmet telles quelles.
pub const CMD_EUPHORIA: u32 = 6;
pub const CMD_REWIND: u32 = 7;

/// Engine Event : les 16 octets de la file des Engine Events (`docs/web/files-moteur.md`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct EventMessage {
    pub kind: u32,
    pub arg: u32,
    pub position: f64,
}

/// Note jugée : 32 octets. Les champs qui ne valent pas pour son `kind` sont à 0.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct NoteMessage {
    pub kind: u32,
    /// Tap, scratch : [`LANE_GREEN`]…
    pub lane: u32,
    /// Scratch : [`DIRECTION_UP`]…
    pub direction: u32,
    /// Crossfade, spike, repère freestyle : [`TARGET_GREEN`]…
    pub target: u32,
    pub start: f64,
    /// Vaut `start` pour une Note simple.
    pub end: f64,
}

/// Zone : 24 octets.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct ZoneMessage {
    /// Type, Lane et paramètre, codés comme l'`arg` de ZoneEnter.
    pub zone: u32,
    pub reserved: u32,
    pub start: f64,
    pub end: f64,
}

/// Marker : 24 octets.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct MarkerMessage {
    pub kind: u32,
    /// Section : son index, celui de SectionStart et de RewindDone.
    pub index: u32,
    pub start: f64,
    /// Tempo : frames entre deux temps ; 0 pour une Section.
    pub beat_frames: f64,
}

/// Jugement : 24 octets.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct ResultMessage {
    pub kind: u32,
    /// Index de la Note, −1 pour un appui en trop.
    pub note: i32,
    pub position: f64,
    /// Écart entre le geste et la Note, en frames (négatif : en avance).
    pub offset: f64,
}

/// Commande du Judge pour le moteur (ADR 0008) : 8 octets.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct JudgeCommandMessage {
    /// [`CMD_EUPHORIA`] ou [`CMD_REWIND`].
    pub kind: u32,
    /// Euphoria : 1 l'active, 0 la coupe.
    pub word: u32,
}

/// État du Judge après le dernier `update` : 56 octets, le `f64` d'abord (52 octets de champs,
/// arrondis à 56 par l'alignement du `f64`).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct StateMessage {
    pub score: f64,
    pub streak: u32,
    pub multiplier: u32,
    pub euphoria_segments: u32,
    /// 1 pendant l'Euphoria.
    pub euphoria_active: u32,
    pub rewind_charges: u32,
    /// 1 pendant le passage rejoué après un Rewind.
    pub replaying: u32,
    /// Jugements écrits par le dernier `update`.
    pub result_count: u32,
    /// Commandes écrites par le dernier `update`.
    pub command_count: u32,
    /// Jugements qui n'ont pas tenu dans le tampon, depuis la création.
    pub results_dropped: u32,
    /// La plus longue série de la Partie.
    pub best_streak: u32,
    /// L'Euphoria Phrase en cours : [`PHRASE_HORS`], [`PHRASE_EN_COURS`] ou [`PHRASE_RATEE`].
    pub euphoria_phrase: u32,
    /// Temps restants de l'Euphoria en cours, 0 sans Euphoria.
    pub euphoria_beats_left: u32,
}

/// Le code de [`StateMessage::euphoria_phrase`].
pub(crate) fn phrase_code(phrase: EuphoriaPhrase) -> u32 {
    match phrase {
        EuphoriaPhrase::Hors => PHRASE_HORS,
        EuphoriaPhrase::EnCours => PHRASE_EN_COURS,
        EuphoriaPhrase::Ratee => PHRASE_RATEE,
    }
}

fn lane(lane: Lane) -> u32 {
    match lane {
        Lane::Green => LANE_GREEN,
        Lane::Blue => LANE_BLUE,
        Lane::Red => LANE_RED,
    }
}

fn target(target: CrossfadeTarget) -> u32 {
    match target {
        CrossfadeTarget::Green => TARGET_GREEN,
        CrossfadeTarget::Centre => TARGET_CENTRE,
        CrossfadeTarget::Blue => TARGET_BLUE,
    }
}

impl From<&Note> for NoteMessage {
    fn from(note: &Note) -> Self {
        let (kind, l, direction, t) = match note.kind {
            NoteKind::Crossfade(c) => (NOTE_CROSSFADE, 0, 0, target(c)),
            NoteKind::Tap(l) => (NOTE_TAP, lane(l), 0, 0),
            NoteKind::Scratch { lane: l, direction } => (
                NOTE_SCRATCH,
                lane(l),
                match direction {
                    ScratchDirection::Up => DIRECTION_UP,
                    ScratchDirection::Down => DIRECTION_DOWN,
                    ScratchDirection::Any => DIRECTION_ANY,
                },
                0,
            ),
            NoteKind::Spike(c) => (NOTE_SPIKE, 0, 0, target(c)),
            NoteKind::FreestyleCue(c) => (NOTE_FREESTYLE, 0, 0, target(c)),
        };
        Self {
            kind,
            lane: l,
            direction,
            target: t,
            start: note.start as f64,
            end: note.end as f64,
        }
    }
}

/// Code d'une Zone : octet 0 = type (0 Scratch, 1 Forced Center, 2 Euphoria, 3 effets,
/// 4 sample, 5 Freestyle Crossfade), octet 1 = Lane, octet 2 = paramètre (effet : 0 Filter,
/// 1 BeatRoll, 2 Delay, + 0x80 pour `all` ; sample : son numéro). Celui de `rro_web::zone_arg`.
fn zone_code(kind: ZoneKind, zone_lane: Lane) -> u32 {
    let (code, parametre) = match kind {
        ZoneKind::Scratch => (0, 0),
        ZoneKind::ForcedCentre => (1, 0),
        ZoneKind::Euphoria => (2, 0),
        ZoneKind::Effect { effect, all } => {
            let effet = match effect {
                EffectKind::Filter => 0,
                EffectKind::BeatRoll => 1,
                EffectKind::Delay => 2,
            };
            (3, effet | if all { 0x80 } else { 0 })
        }
        ZoneKind::Sample(n) => (4, u32::from(n)),
        ZoneKind::FreestyleCrossfade => (5, 0),
    };
    code | lane(zone_lane) << 8 | parametre << 16
}

impl From<&Zone> for ZoneMessage {
    fn from(zone: &Zone) -> Self {
        Self {
            zone: zone_code(zone.kind, zone.lane),
            reserved: 0,
            start: zone.start as f64,
            end: zone.end as f64,
        }
    }
}

impl MarkerMessage {
    pub(crate) fn tempo(marker: &TempoMarker) -> Self {
        Self {
            kind: MARKER_TEMPO,
            index: 0,
            start: marker.start as f64,
            beat_frames: marker.beat_frames,
        }
    }

    pub(crate) fn section(index: usize, section: &Section) -> Self {
        Self {
            kind: MARKER_SECTION,
            index: index as u32,
            start: section.start as f64,
            beat_frames: 0.0,
        }
    }
}

impl From<&JudgeResult> for ResultMessage {
    fn from(r: &JudgeResult) -> Self {
        Self {
            kind: match r.kind {
                JudgeResultKind::Perfect => RESULT_PERFECT,
                JudgeResultKind::Good => RESULT_GOOD,
                JudgeResultKind::Miss => RESULT_MISS,
                JudgeResultKind::Stray => RESULT_STRAY,
                JudgeResultKind::HoldComplete => RESULT_HOLD_COMPLETE,
                JudgeResultKind::HoldBroken => RESULT_HOLD_BROKEN,
            },
            note: r.note.map_or(-1, |i| i as i32),
            position: r.position as f64,
            offset: r.offset as f64,
        }
    }
}

impl From<&JudgeCommand> for JudgeCommandMessage {
    fn from(c: &JudgeCommand) -> Self {
        match *c {
            JudgeCommand::SetEuphoria(on) => Self {
                kind: CMD_EUPHORIA,
                word: u32::from(on),
            },
            JudgeCommand::TriggerRewind => Self {
                kind: CMD_REWIND,
                word: 0,
            },
        }
    }
}

// Codes des Engine Events (`docs/web/files-moteur.md`, `rro_web::EVT_*`). Le décodage est vérifié
// contre l'encodage de `rro-web` (`tests/facade.rs`).
const EVT_BEAT: u32 = 1;
const EVT_SECTION_START: u32 = 2;
const EVT_ZONE_ENTER: u32 = 3;
const EVT_ZONE_EXIT: u32 = 4;
const EVT_MIX_ENDED: u32 = 5;
const EVT_REWIND_GESTURE: u32 = 6;
const EVT_EUPHORIA_BUTTON: u32 = 7;
const EVT_REWIND_DONE: u32 = 8;
const EVT_SAMPLE_TRIGGERED: u32 = 9;
const EVT_BUTTON_DOWN: u32 = 10;
const EVT_BUTTON_UP: u32 = 11;
const EVT_CROSSFADER_ZONE: u32 = 12;
const EVT_SCRATCH_MOTION: u32 = 13;

fn lane_of(code: u32) -> Option<Lane> {
    match code {
        LANE_GREEN => Some(Lane::Green),
        LANE_BLUE => Some(Lane::Blue),
        LANE_RED => Some(Lane::Red),
        _ => None,
    }
}

/// Réciproque de [`zone_code`].
fn zone_of(arg: u32) -> Option<(ZoneKind, Lane)> {
    let parametre = (arg >> 16) & 0xFF;
    let kind = match arg & 0xFF {
        0 => ZoneKind::Scratch,
        1 => ZoneKind::ForcedCentre,
        2 => ZoneKind::Euphoria,
        3 => ZoneKind::Effect {
            effect: match parametre & 0x7F {
                0 => EffectKind::Filter,
                1 => EffectKind::BeatRoll,
                2 => EffectKind::Delay,
                _ => return None,
            },
            all: parametre & 0x80 != 0,
        },
        4 => ZoneKind::Sample(parametre as u8),
        5 => ZoneKind::FreestyleCrossfade,
        _ => return None,
    };
    Some((kind, lane_of((arg >> 8) & 0xFF)?))
}

/// L'Engine Event d'un message de la file, ou `None` si son `kind` ou son `arg` sont inconnus :
/// le Judge l'ignore alors.
pub fn decode_event(m: &EventMessage) -> Option<EngineEvent> {
    let kind = match m.kind {
        EVT_BEAT => EngineEventKind::Beat,
        EVT_SECTION_START => EngineEventKind::SectionStart(m.arg),
        EVT_ZONE_ENTER => {
            let (kind, lane) = zone_of(m.arg)?;
            EngineEventKind::ZoneEnter { kind, lane }
        }
        EVT_ZONE_EXIT => {
            let (kind, lane) = zone_of(m.arg)?;
            EngineEventKind::ZoneExit { kind, lane }
        }
        EVT_MIX_ENDED => EngineEventKind::MixEnded,
        EVT_REWIND_GESTURE => EngineEventKind::RewindGesture,
        EVT_EUPHORIA_BUTTON => EngineEventKind::EuphoriaButton(m.arg != 0),
        EVT_REWIND_DONE => EngineEventKind::RewindDone(m.arg.checked_sub(1)),
        EVT_SAMPLE_TRIGGERED => EngineEventKind::SampleTriggered(u8::try_from(m.arg).ok()?),
        EVT_BUTTON_DOWN => EngineEventKind::ButtonDown(lane_of(m.arg)?),
        EVT_BUTTON_UP => EngineEventKind::ButtonUp(lane_of(m.arg)?),
        EVT_CROSSFADER_ZONE => EngineEventKind::CrossfaderZone(match m.arg {
            0 => CrossfaderZone::Green,
            1 => CrossfaderZone::Centre,
            2 => CrossfaderZone::Blue,
            _ => return None,
        }),
        EVT_SCRATCH_MOTION => EngineEventKind::ScratchMotion(match m.arg {
            0 => PlatterMotion::Up,
            1 => PlatterMotion::Down,
            2 => PlatterMotion::Still,
            _ => return None,
        }),
        _ => return None,
    };
    Some(EngineEvent {
        kind,
        position: m.position as i64,
    })
}
