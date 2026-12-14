//! Messages de taille fixe échangés avec le worklet (PRD M12) : commandes (32 octets), Engine
//! Events (16 octets) et snapshot. Leur disposition est celle des files du `SharedArrayBuffer`
//! (`docs/web/files-moteur.md`) : le worklet les recopie octet pour octet dans la mémoire du WASM.
//!
//! Aucun entier 64 bits : en JS, lire un `BigInt64Array` crée un `BigInt`, donc alloue. Les
//! frames sont des `f64`, exacts jusqu'à 2^53.

use rro_core::{
    Command, CrossfaderZone, DeckMode, EffectKind, EngineEvent, EngineEventKind, Lane,
    OverrideSource, PlatterMotion, Snapshot, TransportCommand, TransportState, TurntableState,
    ZoneKind,
};

/// `kind` des commandes.
pub const CMD_PLAY: u32 = 1;
pub const CMD_PAUSE: u32 = 2;
/// `x` : Song Position visée, en frames.
pub const CMD_SEEK: u32 = 3;
/// `word` : boutons (`buttons::*`) ; `x` : Platter Speed ; `y` : Crossfader ; `z` : dial d'effets.
pub const CMD_INPUT: u32 = 4;
/// `word` : source ([`OVERRIDE_REWIND`]…) ; `y` : cible, ou NaN pour libérer la source.
pub const CMD_OVERRIDE: u32 = 5;
/// `word` : 1 active l'Euphoria, 0 la désactive.
pub const CMD_EUPHORIA: u32 = 6;
pub const CMD_REWIND: u32 = 7;
/// `x` : offset audio, en frames ; `y` : offset vidéo, en frames (exact jusqu'à 2^24 frames).
pub const CMD_OFFSETS: u32 = 8;
/// `x` : latence de sortie annoncée par le navigateur, en frames.
pub const CMD_OUTPUT_LATENCY: u32 = 9;

/// Sources d'Override (`word` de [`CMD_OVERRIDE`], `crossfader_override` du snapshot, où 0 veut
/// dire « aucune »).
pub const OVERRIDE_REWIND: u32 = 1;
pub const OVERRIDE_EUPHORIA: u32 = 2;
pub const OVERRIDE_CENTRE: u32 = 3;

/// Commande : 32 octets, appliquée au début du premier bloc dont l'Output Clock de départ est
/// ≥ `at` (0 : au prochain bloc).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct CommandMessage {
    pub kind: u32,
    pub word: u32,
    /// Output Clock à partir de laquelle la commande s'applique, en frames.
    pub at: f64,
    pub x: f64,
    pub y: f32,
    pub z: f32,
}

impl CommandMessage {
    fn new(kind: u32, at: f64) -> Self {
        Self {
            kind,
            at,
            ..Self::default()
        }
    }

    pub fn play(at: f64) -> Self {
        Self::new(CMD_PLAY, at)
    }

    pub fn pause(at: f64) -> Self {
        Self::new(CMD_PAUSE, at)
    }

    pub fn seek(at: f64, frames: f64) -> Self {
        Self {
            x: frames,
            ..Self::new(CMD_SEEK, at)
        }
    }

    pub fn input(at: f64, state: &TurntableState) -> Self {
        Self {
            word: state.buttons,
            x: f64::from(state.platter_speed),
            y: state.crossfader,
            z: state.effects_dial,
            ..Self::new(CMD_INPUT, at)
        }
    }

    pub fn crossfader_override(at: f64, source: OverrideSource, target: Option<f32>) -> Self {
        Self {
            word: match source {
                OverrideSource::Rewind => OVERRIDE_REWIND,
                OverrideSource::Euphoria => OVERRIDE_EUPHORIA,
                OverrideSource::Centre => OVERRIDE_CENTRE,
            },
            y: target.unwrap_or(f32::NAN),
            ..Self::new(CMD_OVERRIDE, at)
        }
    }

    pub fn euphoria(at: f64, on: bool) -> Self {
        Self {
            word: u32::from(on),
            ..Self::new(CMD_EUPHORIA, at)
        }
    }

    pub fn rewind(at: f64) -> Self {
        Self::new(CMD_REWIND, at)
    }

    pub fn offsets(at: f64, audio: f64, video: f64) -> Self {
        Self {
            x: audio,
            y: video as f32,
            ..Self::new(CMD_OFFSETS, at)
        }
    }

    pub fn output_latency(at: f64, frames: f64) -> Self {
        Self {
            x: frames,
            ..Self::new(CMD_OUTPUT_LATENCY, at)
        }
    }

    /// Encode une commande du moteur, planifiée à l'Output Clock `at`.
    pub fn from_command(at: i64, command: Command) -> Self {
        let at = at as f64;
        match command {
            Command::Transport(TransportCommand::Play) => Self::play(at),
            Command::Transport(TransportCommand::Pause) => Self::pause(at),
            Command::Transport(TransportCommand::Seek(frames)) => Self::seek(at, frames as f64),
            Command::Input(state) => Self::input(at, &state),
            Command::CrossfaderOverride { source, target } => {
                Self::crossfader_override(at, source, target)
            }
            Command::SetEuphoria(on) => Self::euphoria(at, on),
            Command::TriggerRewind => Self::rewind(at),
            Command::SetOffsets { audio, video } => Self::offsets(at, audio as f64, video as f64),
        }
    }

    /// Commande du moteur, ou `None` si `kind` n'en désigne pas une (latence, `kind` inconnu,
    /// source d'Override inconnue).
    pub fn to_command(&self) -> Option<Command> {
        Some(match self.kind {
            CMD_PLAY => TransportCommand::Play.into(),
            CMD_PAUSE => TransportCommand::Pause.into(),
            CMD_SEEK => TransportCommand::Seek(self.x as i64).into(),
            CMD_INPUT => TurntableState {
                platter_speed: self.x as f32,
                buttons: self.word,
                crossfader: self.y,
                effects_dial: self.z,
                timestamp_us: 0,
            }
            .into(),
            CMD_OVERRIDE => Command::CrossfaderOverride {
                source: match self.word {
                    OVERRIDE_REWIND => OverrideSource::Rewind,
                    OVERRIDE_EUPHORIA => OverrideSource::Euphoria,
                    OVERRIDE_CENTRE => OverrideSource::Centre,
                    _ => return None,
                },
                target: (!self.y.is_nan()).then_some(self.y),
            },
            CMD_EUPHORIA => Command::SetEuphoria(self.word != 0),
            CMD_REWIND => Command::TriggerRewind,
            CMD_OFFSETS => Command::SetOffsets {
                audio: self.x as i64,
                video: self.y as i64,
            },
            _ => return None,
        })
    }
}

/// `kind` des Engine Events, et contenu de `arg`.
pub const EVT_BEAT: u32 = 1;
/// `arg` : index de la Section.
pub const EVT_SECTION_START: u32 = 2;
/// `arg` : Zone ([`zone_arg`]).
pub const EVT_ZONE_ENTER: u32 = 3;
pub const EVT_ZONE_EXIT: u32 = 4;
pub const EVT_MIX_ENDED: u32 = 5;
pub const EVT_REWIND_GESTURE: u32 = 6;
/// `arg` : 1 appuyé, 0 relâché.
pub const EVT_EUPHORIA_BUTTON: u32 = 7;
/// `arg` : index de la Section du Checkpoint + 1, ou 0 pour le début du Mix.
pub const EVT_REWIND_DONE: u32 = 8;
/// `arg` : numéro du sample.
pub const EVT_SAMPLE_TRIGGERED: u32 = 9;
/// `arg` : Lane (0 Green, 1 Blue, 2 Red).
pub const EVT_BUTTON_DOWN: u32 = 10;
pub const EVT_BUTTON_UP: u32 = 11;
/// `arg` : zone du Crossfader (0 Green, 1 Centre, 2 Blue).
pub const EVT_CROSSFADER_ZONE: u32 = 12;
/// `arg` : 0 Up, 1 Down, 2 Still.
pub const EVT_SCRATCH_MOTION: u32 = 13;

/// Engine Event : 16 octets.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct EventMessage {
    pub kind: u32,
    pub arg: u32,
    /// Position sur la Timeline, en frames de Song Position.
    pub position: f64,
}

fn lane(lane: Lane) -> u32 {
    match lane {
        Lane::Green => 0,
        Lane::Blue => 1,
        Lane::Red => 2,
    }
}

/// `arg` d'une Zone : octet 0 = type (0 Scratch, 1 Forced Center, 2 Euphoria, 3 effets,
/// 4 sample, 5 Freestyle Crossfade), octet 1 = Lane, octet 2 = paramètre (effet : 0 Filter,
/// 1 BeatRoll, 2 Delay, + 0x80 pour `all` ; sample : son numéro).
pub fn zone_arg(kind: ZoneKind, zone_lane: Lane) -> u32 {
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

impl From<EngineEvent> for EventMessage {
    fn from(event: EngineEvent) -> Self {
        let (kind, arg) = match event.kind {
            EngineEventKind::Beat => (EVT_BEAT, 0),
            EngineEventKind::SectionStart(index) => (EVT_SECTION_START, index),
            EngineEventKind::ZoneEnter { kind, lane } => (EVT_ZONE_ENTER, zone_arg(kind, lane)),
            EngineEventKind::ZoneExit { kind, lane } => (EVT_ZONE_EXIT, zone_arg(kind, lane)),
            EngineEventKind::MixEnded => (EVT_MIX_ENDED, 0),
            EngineEventKind::RewindGesture => (EVT_REWIND_GESTURE, 0),
            EngineEventKind::EuphoriaButton(on) => (EVT_EUPHORIA_BUTTON, u32::from(on)),
            EngineEventKind::RewindDone(section) => {
                (EVT_REWIND_DONE, section.map_or(0, |index| index + 1))
            }
            EngineEventKind::SampleTriggered(n) => (EVT_SAMPLE_TRIGGERED, u32::from(n)),
            EngineEventKind::ButtonDown(l) => (EVT_BUTTON_DOWN, lane(l)),
            EngineEventKind::ButtonUp(l) => (EVT_BUTTON_UP, lane(l)),
            EngineEventKind::CrossfaderZone(zone) => (
                EVT_CROSSFADER_ZONE,
                match zone {
                    CrossfaderZone::Green => 0,
                    CrossfaderZone::Centre => 1,
                    CrossfaderZone::Blue => 2,
                },
            ),
            EngineEventKind::ScratchMotion(motion) => (
                EVT_SCRATCH_MOTION,
                match motion {
                    PlatterMotion::Up => 0,
                    PlatterMotion::Down => 1,
                    PlatterMotion::Still => 2,
                },
            ),
        };
        Self {
            kind,
            arg,
            position: event.position as f64,
        }
    }
}

/// États du transport (`state` du snapshot).
pub const STATE_STOPPED: u32 = 0;
pub const STATE_PLAYING: u32 = 1;
pub const STATE_PAUSED: u32 = 2;
pub const STATE_ENDED: u32 = 3;

/// Snapshot : l'état du moteur à la fin du dernier bloc rendu. Les `f64` d'abord, puis les `u32`.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct SnapshotMessage {
    /// Song Position, en frames (négative pendant le Pré-roll).
    pub song_position: f64,
    /// Output Clock : frames rendues depuis la création du moteur.
    pub output_clock: f64,
    /// Position effective du Crossfader, [−1 ; +1].
    pub crossfader_position: f64,
    pub platter_speed: f64,
    pub effects_param: f64,
    pub audio_offset: f64,
    pub video_offset: f64,
    pub green_deck_position: f64,
    pub green_deck_rate: f64,
    pub blue_deck_position: f64,
    pub blue_deck_rate: f64,
    /// Engine Events perdus : file du moteur ou sortie de la façade pleine.
    pub events_dropped: f64,
    /// Commandes refusées : tampon d'attente plein, ou `kind` inconnu.
    pub commands_rejected: f64,
    /// Latence de sortie appliquée ([`CMD_OUTPUT_LATENCY`]), en frames.
    pub output_latency: f64,
    /// [`STATE_STOPPED`]…
    pub state: u32,
    /// Source de l'Override qui pilote le Crossfader ([`OVERRIDE_REWIND`]…), 0 sans Override.
    pub crossfader_override: u32,
    /// 0 Green, 1 Centre, 2 Blue.
    pub crossfader_zone: u32,
    pub buttons: u32,
    /// 1 pendant un Rewind.
    pub rewinding: u32,
    /// 0 Play, 1 Scratch.
    pub green_deck_mode: u32,
    pub blue_deck_mode: u32,
    /// Commandes en attente de leur `at`.
    pub commands_pending: u32,
}

fn deck_mode(mode: DeckMode) -> u32 {
    match mode {
        DeckMode::Play => 0,
        DeckMode::Scratch => 1,
    }
}

impl SnapshotMessage {
    pub(crate) fn from_snapshot(
        snap: &Snapshot,
        events_dropped: u64,
        commands_rejected: u64,
        commands_pending: usize,
        output_latency: f64,
    ) -> Self {
        Self {
            song_position: snap.song_position_frames as f64,
            output_clock: snap.output_clock_frames as f64,
            crossfader_position: f64::from(snap.crossfader_position),
            platter_speed: f64::from(snap.platter_speed),
            effects_param: f64::from(snap.effects_param),
            audio_offset: snap.audio_offset_frames as f64,
            video_offset: snap.video_offset_frames as f64,
            green_deck_position: snap.green_deck.position_frames,
            green_deck_rate: snap.green_deck.rate,
            blue_deck_position: snap.blue_deck.position_frames,
            blue_deck_rate: snap.blue_deck.rate,
            events_dropped: (snap.events_dropped + events_dropped) as f64,
            commands_rejected: commands_rejected as f64,
            output_latency,
            state: match snap.state {
                TransportState::Stopped => STATE_STOPPED,
                TransportState::Playing => STATE_PLAYING,
                TransportState::Paused => STATE_PAUSED,
                TransportState::Ended => STATE_ENDED,
            },
            crossfader_override: match snap.crossfader_override {
                None => 0,
                Some(OverrideSource::Rewind) => OVERRIDE_REWIND,
                Some(OverrideSource::Euphoria) => OVERRIDE_EUPHORIA,
                Some(OverrideSource::Centre) => OVERRIDE_CENTRE,
            },
            crossfader_zone: match snap.crossfader_zone {
                CrossfaderZone::Green => 0,
                CrossfaderZone::Centre => 1,
                CrossfaderZone::Blue => 2,
            },
            buttons: snap.buttons,
            rewinding: u32::from(snap.rewinding),
            green_deck_mode: deck_mode(snap.green_deck.mode),
            blue_deck_mode: deck_mode(snap.blue_deck.mode),
            commands_pending: commands_pending as u32,
        }
    }
}
