# Input judgement lives outside the engine

The mix engine only produces the audio, the clock and the Engine Events. Judgement (timing windows, validation of scratches and crossfades, score, gauges) lives in a separate Judge module, in C# in v1, which reads the same Timeline and the same Engine Events. This split keeps the audio thread simple and lets the audio be tested without scoring rules. In return, everything that depends on a gauge (rewind, Euphoria) is decided by the application and requested from the engine by command (see ADR 0008). If it turns out that a missed note cuts a Stem, a new ADR will be needed, because the engine currently receives no feedback from the Judge.

**Amendment of 2026-12-07 (ADR 0015)**: the Judge moves from C# to a Rust crate, `rro-judge`, compiled to WASM. It stays outside the engine.
