//! Moteur de mix : aucune dépendance à un adapter, une API audio ou du matériel.

mod channel;
mod crossfader;
mod deck;
mod effects;
mod events;
mod input;
mod mix;
pub mod ports;
mod renderer;
mod sampler;
mod timeline;

pub use channel::{channel, channel_with_effects, Controller, QueueFull};
pub use crossfader::{CrossfaderConfig, CrossfaderCurve, CrossfaderZone, OverrideSource};
pub use deck::{DeckMode, DeckState, ScratchConfig};
pub use effects::{Effect, EffectBank, EffectContext, EffectSlot, EffectsConfig};
pub use events::{EngineEvent, EngineEventKind, PlatterMotion};
pub use input::{
    buttons, CrossfaderResolution, InputCapabilities, InputDevice, InputPump, PumpReport,
    TurntableState,
};
pub use mix::{Mix, Stem, CHANNELS};
pub use renderer::{
    Command, GestureConfig, Renderer, RendererConfig, RewindConfig, Snapshot, TransportCommand,
    TransportState, DEFAULT_PREROLL_FRAMES,
};
pub use sampler::SamplerConfig;
pub use timeline::{
    CrossfadeNote, CrossfadeTarget, Difficulty, EffectKind, Lane, PlayNote, PlayNoteKind,
    ScratchDirection, Section, TempoMarker, Timeline, Zone, ZoneKind,
};

/// Fréquence d'échantillonnage interne du moteur.
pub const SAMPLE_RATE: u32 = 48_000;

/// Convertit des microsecondes en frames à 48 kHz, arrondies à la frame la plus proche
/// (demi-frame : loin de zéro). Le cœur compte en frames ; les µs ne servent qu'aux frontières.
pub fn frames_from_us(us: i64) -> i64 {
    let scaled = us * i64::from(SAMPLE_RATE) / 1_000; // en millièmes de frame
    (scaled + scaled.signum() * 500) / 1_000
}

/// Convertit des frames à 48 kHz en microsecondes, arrondies à la µs la plus proche
/// (demi : loin de zéro). Réciproque de `frames_from_us`, pour les frontières.
pub fn us_from_frames(frames: i64) -> i64 {
    // 1 frame = 1 000 000 / 48 000 µs = 125 / 6 µs.
    let sixths = frames * 125;
    (sixths + sixths.signum() * 3) / 6
}
