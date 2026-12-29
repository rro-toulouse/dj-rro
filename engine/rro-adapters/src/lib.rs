//! Implémentations des ports définis dans `rro-core` (audio, HID, clavier…).

mod calibration;
mod chart;
mod circular;
#[cfg(feature = "cpal")]
mod cpal_backend;
mod decoder;
pub mod effects;
pub mod golden;
#[cfg(feature = "midi")]
pub mod midi;
mod native;
mod offline;
mod opus;
mod platter_speed;
pub mod ps3;
mod report_decoder;
mod script;
mod settings;
#[cfg(feature = "terminal-keyboard")]
mod terminal_keyboard;
pub mod wav;
pub mod wii;

pub use calibration::LatencyCalibration;
pub use chart::{chart_file_name, parse_chart, validate_chart, ChartError, ChartItem};
#[cfg(feature = "cpal")]
pub use cpal_backend::CpalBackend;
pub use decoder::{probe_audio, AudioInfo, SymphoniaDecoder};
pub use native::{
    lane_name, load_mix, stem_file_names, validate_mix, MemoryMixFiles, MemoryMixHeaders, MixFiles,
    MixHeaders, MixSummary, NativeMixSource, STEM_EXTENSIONS, STEM_LANES,
};
pub use offline::OfflineBackend;
pub use report_decoder::ReportDecoder;
pub use script::{Scheduled, Script, ScriptError};
pub use settings::JsonSettingsStore;
#[cfg(feature = "terminal-keyboard")]
pub use terminal_keyboard::{
    open as open_terminal_keyboard, translate as translate_key, AppKey, AppKeys, KeyAction,
    RawModeGuard, TerminalKeyboardInput, KEYBOARD_CAPABILITIES,
};
