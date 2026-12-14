# Engine queues in the browser

Format of the exchanges between the main thread and the engine, which runs in an AudioWorklet (ADR 0014, PRD M12). There are four `SharedArrayBuffer`s:

- the **command queue**, from the main thread to the worklet;
- the **Engine Event queue**, from the worklet to the main thread;
- the **log of applied commands**, from the worklet to the main thread (PRD M16);
- the **snapshot**, written by the worklet and read by the page.

The worklet copies messages word by word between these SABs and the WASM memory (`engine/rro-web`).

**Sources of truth, to keep together:**

| Where | What it contains |
|---|---|
| `engine/rro-web/src/messages.rs`, `lib.rs` | Layout and codes, Rust side |
| `web/src/moteur/format.ts`, `commandes.ts`, `etat.ts` | The same, TS side |
| This document | The readable reference |

`web/tests/format.test.ts` checks that the TS constants are the Rust ones, and the queue capacities of this document. `engine/rro-web/tests/disposition.rs` checks the sizes and offsets of the Rust structures.

## Rules

- **No allocation in `process()`**, on the Rust side as on the JS side:
  - Views (`Int32Array`, `Float32Array`) are created once, in the constructors.
  - Messages are copied word by word.
  - The ESLint rule of `web/eslint.config.js` forbids in `web/src/temps-reel/` anything that allocates (`new`, literals, closures, template literals, spreads, `subarray`, `postMessage`…), outside constructors and static methods.
- **No 64-bit integers**: reading a `BigInt64Array` creates a `BigInt`. Frames are `f64`s, exact up to 2^53.
- **Little-endian**, like the WASM memory.
- **The WASM memory only grows when a Mix is loaded.** Changing Mix means a new engine and a new `MoteurWorklet`.

## Loading a Mix, through the node's port

The Mix does not go through the SABs, but through the `port` of the `AudioWorkletNode` `rro-moteur` (`web/src/moteur/chargement.ts`):

1. The main thread reads `mix.json` and the Chart of the Difficulty, then decodes the Stems and the samples (`decodeAudioData`, AudioContext at 48 kHz).
2. It sends `{ type: "charger", message }`, transferring the buffers, so without a copy.
3. The worklet writes the files into the WASM and interleaves the channels there, outside `process()` (`web/src/worklet/chargement.ts`). It then calls `rro_mix_load`.
4. It answers `{ type: "charge" }`, or `{ type: "erreur", texte }` with the engine's error.

`{ type: "memoire" }` asks for the size of the WASM memory. The worklet answers `{ type: "memoire", octets }`; the browser tests use it to check that it does not grow during rendering.

`{ type: "arreter" }` frees the engine: changing Mix means a new node.

## Message queues

A queue is SPSC: a single producer, a single consumer, each with its own `FileSab` on the same SAB. Its capacity is a power of 2.

| Words (Int32) | Content |
|---|---|
| 0 | Write index, written by the producer (`Atomics.store`) |
| 1 | Read index, written by the consumer (`Atomics.store`) |
| 2 | Dropped messages (`Atomics.add`), Engine Event and log queues only |
| 3 | Reserved |
| 4 … | `capacity × words per message`. The message of index `i` is at slot `i & (capacity − 1)` |

The indices grow without end and wrap on 32 bits; `(write − read) | 0` gives the number of pending messages.

| Queue | Capacity | Message | When it is full |
|---|---|---|---|
| Commands | 256 | 32 bytes | The write is refused (`ecrire` returns `false`) |
| Engine Events | 1024 | 16 bytes | The Engine Event is dropped and counted (word 2) |
| Log | 4096 | 32 bytes | The entry is dropped and counted (word 2): the Performance can no longer be replayed |

## Command (32 bytes)

| Bytes | Field | Type |
|---|---|---|
| 0 | `kind` | u32 |
| 4 | `word` | u32 |
| 8 | `at` | f64: Output Clock in frames from which the command applies (0: at the next block) |
| 16 | `x` | f64 |
| 24 | `y` | f32 |
| 28 | `z` | f32 |

**When a command applies**: at the start of the first block whose starting Output Clock is ≥ `at`, in order of arrival. This is the rule of `OfflineBackend::render_script`.

**The waiting buffer**: the facade keeps the commands that are not yet due in a buffer of 256 slots. Beyond that, it refuses them and counts them in `commands_rejected` of the snapshot. An unknown `kind` is counted there too.

| `kind` | Command | `word` | `x` | `y` | `z` |
|---|---|---|---|---|---|
| 1 | Play | | | | |
| 2 | Pause | | | | |
| 3 | Seek | | Target Song Position, in frames | | |
| 4 | Input (Turntable State) | Buttons (Green 1, Red 2, Blue 4, Euphoria 8, + 16, − 32) | Platter Speed (turns/s) | Crossfader [−1 ; +1] | Effects dial [0 ; 1] |
| 5 | Crossfader Override | Source: 1 Rewind, 2 Euphoria, 3 Centre | | Target, or NaN to release the source | |
| 6 | Euphoria | 1 on, 0 off | | | |
| 7 | Rewind | | | | |
| 8 | Calibration offsets | | Audio, in frames | Video, in frames (exact up to 2^24) | |
| 9 | Output latency | | In frames (`baseLatency + outputLatency`) | | |

## Log of applied commands (32 bytes)

One entry per applied command, in order of application: it is the **Command** as it was received, in the same format, but its `at` is replaced by the starting Output Clock of the block that applied it. A command sent with `at` = 0 therefore takes the actual Output Clock of its application.

Put back as is into the command queue of a fresh engine, an entry applies at the same block: this is what makes a Performance replayable to the frame (PRD M16, Recording).

**Facade side**: `rro_render` fills `rro_journal`, whose `rro_journal_len` gives the number of entries of the block. It holds `JOURNAL_CAPACITY` (256), as many as the waiting buffer: it does not overflow. The worklet copies them into the log queue.

**What does not go in**: a refused command (waiting buffer full, unknown `kind`); it is counted in `commands_rejected`. A command that the engine's internal queue does not accept stays pending, and is only logged at the block that applies it.

**Page side**: `MoteurWeb.viderJournal` and `journalPerdus`. The `Partie` empties the queue on every tick and keeps the whole log (`Partie.journal`, decoded by `lireCommande`). As soon as an entry is lost, `Partie.rejouable` becomes `false`.

## Engine Event (16 bytes)

| Bytes | Field | Type |
|---|---|---|
| 0 | `kind` | u32 |
| 4 | `arg` | u32 |
| 8 | `position` | f64: position on the Timeline, in frames of Song Position |

| `kind` | Engine Event | `arg` |
|---|---|---|
| 1 | Beat | |
| 2 | SectionStart | Index of the Section |
| 3 | ZoneEnter | Zone, see below |
| 4 | ZoneExit | Zone |
| 5 | MixEnded | |
| 6 | RewindGesture | |
| 7 | EuphoriaButton | 1 pressed, 0 released |
| 8 | RewindDone | Index of the Checkpoint's Section + 1, or 0 for the start of the Mix |
| 9 | SampleTriggered | Sample number |
| 10 | ButtonDown | Lane: 0 Green, 1 Blue, 2 Red |
| 11 | ButtonUp | Lane |
| 12 | CrossfaderZone | 0 Green, 1 Centre, 2 Blue |
| 13 | ScratchMotion | 0 Up, 1 Down, 2 Still |

**Zone** (`arg` of ZoneEnter and ZoneExit):

| Byte | Content | Values |
|---|---|---|
| 0 | Type | 0 Scratch, 1 Forced Center, 2 Euphoria, 3 effects, 4 sample, 5 Freestyle Crossfade |
| 1 | Lane | 0 Green, 1 Blue, 2 Red |
| 2 | Parameter | Effect: 0 Filter, 1 BeatRoll, 2 Delay, + 0x80 for an `all` Zone; sample: its number |

## Snapshot (144 bytes, under seqlock)

| Words (Int32) | Content |
|---|---|
| 0 | Sequence counter |
| 1 | Reserved, to align the data on 8 bytes |
| 2 … 37 | The snapshot, 36 words |

**Writing and reading:**
- **The worklet** publishes at the end of each `process()`. It increments the counter, which becomes odd, copies the data, then increments it again.
- **The page** reads on every frame. A read that sees the counter odd, or sees it change during the copy, is refused: it will be redone on the next frame.

| Bytes | Field | Type |
|---|---|---|
| 0 | `song_position` (negative during the Pre-roll) | f64 |
| 8 | `output_clock` | f64 |
| 16 | `crossfader_position`, effective, [−1 ; +1] | f64 |
| 24 | `platter_speed` | f64 |
| 32 | `effects_param` | f64 |
| 40 | `audio_offset` | f64 |
| 48 | `video_offset` | f64 |
| 56 | `green_deck_position` | f64 |
| 64 | `green_deck_rate` | f64 |
| 72 | `blue_deck_position` | f64 |
| 80 | `blue_deck_rate` | f64 |
| 88 | `events_dropped`: engine queue or facade output full | f64 |
| 96 | `commands_rejected`: waiting buffer full or unknown `kind` | f64 |
| 104 | `output_latency`: output latency applied (command 9) | f64 |
| 112 | `state`: 0 Stopped, 1 Playing, 2 Paused, 3 Ended | u32 |
| 116 | `crossfader_override`: 0 none, 1 Rewind, 2 Euphoria, 3 Centre | u32 |
| 120 | `crossfader_zone`: 0 Green, 1 Centre, 2 Blue | u32 |
| 124 | `buttons` | u32 |
| 128 | `rewinding`: 0 or 1 | u32 |
| 132 | `green_deck_mode`: 0 Play, 1 Scratch | u32 |
| 136 | `blue_deck_mode` | u32 |
| 140 | `commands_pending`: commands waiting for their `at` | u32 |

Positions, durations and offsets are in frames at 48 kHz.
