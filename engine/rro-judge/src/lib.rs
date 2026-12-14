//! Judge (ADR 0001, ADR 0015, PRD M13) : juge les Notes d'une Partie à partir des Engine Events du
//! moteur, tient le score, la série, le multiplicateur, l'Euphoria et le Rewind, et demande au
//! moteur `SetEuphoria` et `TriggerRewind` (ADR 0008). Portage d'un premier Judge en C#, à
//! l'égalité de ses golden (`engine/tests/golden/judge/`).
//!
//! Crate pure : ni E/S, ni horloge, ni réseau. Les positions sont en frames de Song Position.

mod config;
mod judge;
mod notes;
mod score;

pub use config::JudgeConfig;
pub use judge::{Judge, JudgeCommand, JudgeResult, JudgeResultKind};
pub use notes::{playable_notes, Note, NoteKind};
pub use score::EuphoriaPhrase;
