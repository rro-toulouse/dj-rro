# Judge golden files

Equivalence oracle for the Judge (PRD M13, ticket 1): for each scripted Performance, what the Judge sees (the **trace**) and what the C# Judge makes of it (the **expected outputs**). The Rust Judge (`rro-judge`) must give, tick by tick, the same outputs from the same traces.

## Contents

One folder per Performance, each played in Easy and in Expert on the Mix `../mixes/judge/<partie>` (16 s, 120 BPM, Sections A at 0 s and B at 8 s, Charts written by `gen-test-mix`):

| Performance | What it covers |
|---|---|
| `taps` | Perfect, Good, early and late, missed Note, press outside the window, wrong Lane, chord, extra press; Easy has fewer Notes, its extra presses are Strays. The multiplier goes to ×2 in Expert. |
| `tenue` | Held Note held to the end, released too early, caught late; extra press during a hold; hold points on each beat. |
| `scratch` | Scratches in the expected direction, in the wrong direction (Expert), held scratch kept despite a brief stop of the turntable (stop tolerance), held scratch broken by a long stop, turntable movement without a button. |
| `crossfade` | Crossfades and spikes, late, too late, already in the right zone when passing; the crossfade at 9.5 s, under forced centre, is not among the Judge's Notes. |
| `euphoria` | Clean Euphoria Phrase (one segment), Phrase with a miss (none), button with no segment, `SetEuphoria(true)`, Notes at doubled multiplier, crossfades played by the engine, button during Euphoria, `SetEuphoria(false)` after 16 beats. |
| `rewind` | Rewind charge after 40 (Easy) or 60 (Expert) Notes in a row, Rewind gesture, `TriggerRewind`, return to the Checkpoint of Section B, replayed passage (doubled multiplier, misses with no effect on the streak). |

In each folder:

- `script.json`: the Performance, in the input script format (`rro_adapters::Script`). It is a source: it is written by hand.
- `trace_<difficulté>.json`: the trace written by `rro-cli judge-trace`.
- `expected_<difficulté>.json`: the outputs of the C# Judge, written by its `JudgeGoldenTests` tests (removed along with Unity in M15, #326).

## Trace

`rro-cli judge-trace <mix> <script.json> --difficulty <d> -o <trace.json>` renders the Performance offline with the real engine, in blocks of 128 frames, like `GameSession` offline. One Note or one tick per line:

- `notes`: the Notes the Judge sees, those of `GameChart.From` (crossfades and spikes under forced centre removed), sorted by start, crossfades first at equal start. These are its Note indices.
- `ticks`: every 4096 frames, the Output Clock (`clock`), the Song Position (`position`), the Engine Events published during the tick (`events`) and the application commands applied to the engine during the tick (`applied`).

The script's `euphoria` and `rewind` commands stand in for the Judge's commands, which `GameSession` applies to the engine before the next tick. They must therefore fall at the start of a tick (an `at` that is a multiple of 4096): `judge-trace` rejects the others. `JudgeGoldenTests` checked that each Judge command is applied by the script at the start of the next tick.

## Expected outputs

One tick per line, in the order of the trace's ticks. For each tick, after `Judge.Update(events, position)` then `TakeCommands()` with `JudgeConfig.ForDifficulty`:

- `results`: the tick's `JudgeResult`s (`kind` in snake_case, `note`, `position`, `offset`);
- `commands`: the Judge's commands (`set_euphoria` with `on`, or `trigger_rewind`);
- `score`, `streak`, `multiplier`, `euphoria_segments`, `rewind_charges`: the state of the Judge after the tick.

## Regenerating

After a change to the engine, to `judge-trace` or to a script:

1. If the Charts change: `cargo run -p rro-adapters --example gen-test-mix`.
2. The traces: `RRO_UPDATE_GOLDEN=1 cargo nextest run -p rro-cli --test judge_trace`. Without the variable, this test fails if a committed trace is no longer the one `judge-trace` writes.
3. The expected outputs are **frozen**: they come from the C# Judge, removed along with Unity, `dotnet/` and the C FFI in M15 (#326). No tool in the repo rewrites them. If a trace changes, `rro-judge` can no longer be compared with an independent output: rewriting the outputs from `rro-judge` would turn the golden files into a non-regression test, and needs an explicit decision in the PR. To get the C# Judge back, take it from the Git history, before the merge of #326.
