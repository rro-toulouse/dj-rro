# The Judge moves to Rust, still outside the engine

The Judge, written in C# since M7a (ADR 0001), is ported to a Rust crate, `rro-judge`, compiled to WASM. It runs outside the audio thread: on the main thread or in a Web Worker, chosen at the Judge's milestone according to input access. It reads the same Timeline and the engine's Engine Events (ADR 0014). The application still decides rewind and Euphoria (ADR 0008).

`rro-judge` depends on `rro-core` for the Timeline types, never the other way round.

The C# Judge's tests are translated into Rust tests before the Judge's code. `dotnet/` is removed along with Unity (ADR 0013).

**Rejected alternatives:**
- **A Judge in TypeScript**: a second language for the game logic, tested separately from the engine.
- **The Judge in `rro-core`**: contrary to ADR 0001, which keeps scoring rules outside the engine.

All computation thus stays in Rust and is tested by `cargo nextest`, and the TS layer stays as thin as the C# layer was.

Amends ADR 0001, which said "in C# in v1".

Source: grill of the web port and publication (2026-12-07).

**Amendment of 2026-12-07 (M13 grill)**:
- The Judge runs on the main thread, called on every frame, through `rro-page` (ADR 0014). The Performance pauses when the tab goes to the background.
- `GameSession` is not ported to Rust: its orchestration role becomes a TS class, `Partie`. Only the tests that concern judgement (`JudgeTests`, `ScoreTests`, `PlayableNotesTests`, part of `GameSessionTests`) are translated into Rust. The other C# Judge tests go to Vitest (PRD M13 §3).
- Equivalence with the C# is proven by golden traces: `rro-cli` writes the Engine Events of a scripted Performance, the C# Judge writes its outputs, and `rro-judge` must reproduce them.
