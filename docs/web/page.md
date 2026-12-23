# The Judge in the page (`rro_page.wasm`)

Format of the exchanges between the page and `rro_page.wasm`, the WASM binary of the main thread (ADR 0014 and 0015 as amended, PRD M13). It carries the Judge (`rro-judge`) and the Timeline of the Chart, parsed by `rro-adapters`. The engine itself runs in the AudioWorklet (`rro_web.wasm`, `docs/web/files-moteur.md`).

**Sources of truth, to keep together:**

| Where | What it contains |
|---|---|
| `engine/rro-page/src/messages.rs`, `lib.rs` | Layout and codes, Rust side |
| `web/src/partie/format.ts`, `juge-page.ts` | The same, TS side |
| This document | The readable reference |

`web/tests/partie/format-page.test.ts` checks that the TS constants are the Rust ones. `engine/rro-page/tests/disposition.rs` checks the sizes and offsets of the Rust structures.

## Rules

- **C API**: `extern "C"` functions, pointers into linear memory, no strings, no `wasm-bindgen`. The last error is the only text: UTF-8 JSON (`rro_page_last_error`, see "Errors").
- **No 64-bit integers**: frames and the score are `f64`s, exact up to 2^53.
- **Little-endian**, like the WASM memory.
- **The memory may grow on every call**: the Judge allocates. This is not the audio thread. The page rebuilds its views on `memory.buffer` on every read.
- **Same codes as the engine**: Lanes, targets and Zones are encoded as in the Engine Events, and the Judge's commands have the `kind` of the engine's commands.

## Life cycle

1. `rro_page_new()` creates the facade.
2. `rro_page_chart_alloc(page, len)` reserves the bytes of the Chart, which the page writes there. `rro_page_create(page, difficulty, Mix frames)` parses it and creates the Judge of the Difficulty (1 to 5: Beginner to Expert). The Mix duration is used to validate the Chart. Returns 0, or −1 with the error of `rro_page_last_error` (length: `rro_page_last_error_len`): the facade then has neither Judge nor Timeline.
3. The Timeline is read in `rro_page_notes`, `rro_page_zones` and `rro_page_markers`, with their counts (`rro_page_note_count`…).
4. On each tick of the `Partie`, the Engine Events drained from the queue are copied into `rro_page_events` (1024 slots). `rro_page_update(page, n, song position)` judges them in order, then closes what the Song Position has passed. It writes the judgements into `rro_page_results` and the commands into `rro_page_commands`, updates `rro_page_state`, and returns the number of judgements.
5. `rro_page_free(page)` frees the facade.

## Validating a Mix on import

Independent of the Judge (PRD M16, ticket 2). The page does it from the raw bytes of the files: `decodeAudioData` resamples and would hide a Stem at 44.1 kHz.

1. For each file of the Mix, `rro_page_mix_alloc(page, len)` reserves its bytes, which the page writes there, then `rro_page_mix_add(page, slot)` adds it. An audio file is only kept long enough to read its header, with `symphonia` for FLAC and WAV, and by reading the Ogg pages for Opus (channels from the `OpusHead`, duration = final granule position − pre-skip, PRD M17): the memory holds the largest file, not the whole Mix. An unknown slot returns −1 (`SlotInconnu`).
2. `rro_page_mix_validate(page)` applies the loading rules (`rro_adapters::validate_mix`): `mix.json`, the three Stems in 48 kHz stereo, of the same duration, a single file per Lane and the same codec for all three, each Chart present, and each sample it targets. Returns the mask of Difficulties (bit `d − 1`), or −1 with the error of `rro_page_last_error`. The Mix duration is then read in `rro_page_mix_frames`. The added files are forgotten.

| Slot | File |
|---|---|
| `MIX_SLOT_MIX_JSON` = 0 | `mix.json` |
| `MIX_SLOT_STEM` + 3 × c + l = 2 to 7 | the Stem of Lane l (0 to 2: `green`, `blue`, `red`) in codec c (0: `.flac`, 1: `.opus`), from the name table (`stem_file_names`, `src/moteur/stems.ts`) |
| `MIX_SLOT_CHART` + d = 11 to 15 | `chart_<difficulté>.json`, d from 1 (Beginner) to 5 (Expert) |
| `MIX_SLOT_SAMPLE` + n = 101 to 199 | `samples/NN.wav` |

## Generating Charts

The Generated Charts of an Import (ADR 0016; rules in `docs/import/auto-chart.md`). The analysis blocks its thread for several seconds, so the game does it in a Web Worker, with its own instance of `rro_page.wasm`.

1. For each Lane, `rro_page_stem_alloc(page, frames)` reserves the PCM of the Stem, 48 kHz interleaved stereo (2 × `frames` `f32`s), which the page writes there, then `rro_page_stem_add(page, lane)` reduces it to mono and frees it. Adding a Stem forgets the previous analysis.
2. `rro_page_analyse(page, bpm)` analyses the three Stems, at the given BPM, or at the tempo detected in `red` when `bpm` is 0. After a success the Stems are freed; after a rejection they are kept, so that the page can ask again with a BPM.
3. `rro_page_analyse_bpm` gives the BPM, and `rro_page_analyse_unstable` gives 1 when the BPM needs checking. `rro_page_analyse_set_bpm(page, bpm)` changes it at once, without the Stems.
4. `rro_page_chart_generate(page, difficulty)` (1 to 5) writes the text of `chart_<difficulté>.json`, read at `rro_page_chart_text` (length: `rro_page_chart_text_len`).

The functions that can fail return 0, or −1 with the error of `rro_page_last_error`. On the TS side, `GenerateurCharts` (`src/import/generateur-charts.ts`) wraps these functions, and `AtelierCharts` (`src/import/atelier-charts.ts`) runs it in its Worker.

## Errors

When a function returns −1, `rro_page_last_error` (length: `rro_page_last_error_len`) gives the error as JSON (PRD M18, ticket 2):

```json
{"code": "PasStereo", "params": {"fichier": "red.flac", "canaux": 1}, "message": "red.flac a 1 canal, stéréo attendue"}
```

- `code` is stable: the page translates it through a key of its catalogue. A code never changes meaning; a new case gets a new code.
- `params` is an object with camelCase keys. Files are named as in the Mix (`red.flac`, `samples/01.wav`), durations are in frames.
- `message` is a fallback message, for logs: the page does not display it (PRD M18, ticket 6).
- A `detail` comes from a parser or a decoder. It is not translated.

On the TS side, `lireErreur` (`src/partie/juge-page.ts`) reads this JSON. `JugePage.creer` throws an `ErreurPage`, and `validerMix` an `ErreurMix` (`src/bibliotheque/validation.ts`), which carry `code` and `params`. `texteErreur` displays them through the catalogue key `erreurs.mix.<code>` (`erreurs.mix.ChartInvalide.element` when `element` is not `null`); `tests/i18n/erreurs.test.ts` checks that every code of the Rust has its key, with the parameters of these tables.

### Mix rejection (`rro_page_mix_validate`)

The rules of `rro_core::ports::MixError`, the first one broken in the order of validation.

| Code | Parameters | Case |
|---|---|---|
| `FichierManquant` | `fichier` | A required file is missing: `mix.json`, a Stem, a sample targeted by a Zone |
| `TexteNonUtf8` | `fichier` | `mix.json` or a Chart is not UTF-8 |
| `JsonIllisible` | `fichier`, `detail` | `mix.json` is not the expected JSON |
| `FormatInconnu` | `fichier`, `format`, `attendu` | The format version of `mix.json` is not supported |
| `StemDouble` | `flac`, `opus` | A Lane has two Stems, one per codec |
| `CodecsMelanges` | `reference`, `fichier` | A Stem does not have the codec of the green Stem (`reference`) |
| `AudioIllisible` | `fichier`, `detail` | The header of an audio file cannot be read |
| `FrequenceInvalide` | `fichier`, `frequence`, `attendue` | An audio file is not at 48 kHz (Hz) |
| `PasStereo` | `fichier`, `canaux` | An audio file is not stereo |
| `DureeDifferente` | `reference`, `framesReference`, `fichier`, `frames` | A Stem does not have the duration of the green Stem (`reference`) |
| `ChartInvalide` | `fichier`, `element`, `index`, `detail` | A Chart is rejected; `element` (`marker`, `note`, `zone`) and `index` point to the offending element, `null` when it is the whole document |

### Chart generation rejection

| Code | Parameters | Case |
|---|---|---|
| `TempoIntrouvable` | — | `rro_page_analyse`: no tempo in `red` and no BPM given |
| `BpmInvalide` | `bpm` (`null` for NaN) | A BPM outside 20 to 400 |
| `MixTropCourt` | — | Less than one bar |
| `StemsDeDureesDifferentes` | — | The three Stems do not have the same length |

### Internal errors

Errors of the page that the player does not see; their message is in English.

| Code | Parameters | Function, case |
|---|---|---|
| `SlotInconnu` | `slot` | `rro_page_mix_add`: unknown slot |
| `LaneInconnue` | `lane` | `rro_page_stem_add`: Lane outside 0 to 2 |
| `StemManquant` | `lane` | `rro_page_analyse`: no Stem for this Lane |
| `AnalyseAbsente` | — | `rro_page_analyse_set_bpm` or `rro_page_chart_generate` before an analysis |
| `DifficulteInconnue` | `difficulte` | `rro_page_create`, `rro_page_chart_generate`: Difficulty outside 1 to 5 |
| `TexteNonUtf8` | `fichier` (`"chart"`) | `rro_page_create`: Chart not UTF-8 |
| `DureeInvalide` | `frames` (`null` for NaN) | `rro_page_create`: Mix duration negative or NaN |
| `ChartInvalide` | `element`, `index`, `detail` | `rro_page_create`: Chart rejected, without `fichier` |
| `Io` | `fichier`, `detail` | An I/O error while loading; validation reads bytes in memory and returns none |

## Buffers and capacities

| Buffer | Slots | When it is full |
|---|---|---|
| Engine Events | 1024, the capacity of the Engine Event queue | The following ones are not read |
| Judgements | 256 | The following ones are counted in `results_dropped` |
| Commands | 16 | The following ones are lost (the Judge returns at most two per tick) |

An Engine Event whose `kind` or `arg` is unknown is ignored.

## Engine Event (16 bytes)

The message of the Engine Event queue, copied as is: see `docs/web/files-moteur.md`.

## Note (32 bytes)

The judged Notes, in the Judge's order: crossfades and play Notes sorted by start, crossfades first at equal start. The crossfades and spikes of a Forced Center Zone are removed. The index of a Note is that of the judgements.

| Bytes | Field | Type |
|---|---|---|
| 0 | `kind`: 1 crossfade, 2 tap, 3 scratch, 4 spike, 5 freestyle cue | u32 |
| 4 | `lane` (tap, scratch): 0 Green, 1 Blue, 2 Red | u32 |
| 8 | `direction` (scratch): 0 Up, 1 Down, 2 Any | u32 |
| 12 | `target` (crossfade, spike, freestyle cue): 0 Green, 1 Centre, 2 Blue | u32 |
| 16 | `start`, in frames | f64 |
| 24 | `end`: equals `start` for a simple Note | f64 |

Fields that do not apply to the `kind` are 0.

## Zone (24 bytes)

The Zones of the Chart, sorted by start.

| Bytes | Field | Type |
|---|---|---|
| 0 | `zone`: type, Lane and parameter, encoded like the `arg` of ZoneEnter (`docs/web/files-moteur.md`) | u32 |
| 4 | Reserved | u32 |
| 8 | `start` | f64 |
| 16 | `end` | f64 |

## Marker (24 bytes)

The tempo Markers, then the Section Markers, each sorted by start.

| Bytes | Field | Type |
|---|---|---|
| 0 | `kind`: 1 tempo, 2 Section | u32 |
| 4 | `index`: index of the Section, the one of SectionStart and RewindDone; 0 for a tempo | u32 |
| 8 | `start` | f64 |
| 16 | `beat_frames`: frames between two beats; 0 for a Section | f64 |

Section names are not exposed.

## Judgement (24 bytes)

| Bytes | Field | Type |
|---|---|---|
| 0 | `kind`: 1 Perfect, 2 Good, 3 Miss, 4 extra press (Stray), 5 Held Note held to the end, 6 Held Note released | u32 |
| 4 | `note`: index of the Note, −1 for an extra press | i32 |
| 8 | `position`: position of the judgement, in frames | f64 |
| 16 | `offset`: gap between the gesture and the Note, in frames (negative: early); 0 without a gesture | f64 |

## Judge command (8 bytes)

To be passed on to the engine (ADR 0008), in order, through the command queue.

| Bytes | Field | Type |
|---|---|---|
| 0 | `kind`: 6 Euphoria, 7 Rewind (the codes of the engine's commands) | u32 |
| 4 | `word`: Euphoria, 1 turns it on, 0 turns it off | u32 |

## State (56 bytes)

The state of the Judge after the last `rro_page_update`, or after `rro_page_create`.

| Bytes | Field | Type |
|---|---|---|
| 0 | `score` | f64 |
| 8 | `streak`: Notes hit in a row | u32 |
| 12 | `multiplier`: ×1 to ×4, doubled during Euphoria or the replayed passage | u32 |
| 16 | `euphoria_segments` | u32 |
| 20 | `euphoria_active`: 0 or 1 | u32 |
| 24 | `rewind_charges`: 0 or 1 | u32 |
| 28 | `replaying`: 1 during the passage replayed after a Rewind | u32 |
| 32 | `result_count`: judgements of the last `update` | u32 |
| 36 | `command_count`: commands of the last `update` | u32 |
| 40 | `results_dropped`: judgements that did not fit in the buffer, since creation | u32 |
| 44 | `best_streak`: the longest streak of the Performance, for the end screen | u32 |
| 48 | `euphoria_phrase`: the current Euphoria Phrase, 0 outside a phrase, 1 in progress without a Miss, 2 failed (from its first Miss, replayed passage included) | u32 |
| 52 | `euphoria_beats_left`: beats left in the current Euphoria, 0 without Euphoria | u32 |

## The `Partie`

`web/src/partie/partie.ts` connects the Judge to the engine. On each tick, called on every `requestAnimationFrame` during play:

1. it drains the Engine Event queue;
2. it reads the Song Position in the snapshot (the last known one if a worklet write is in progress);
3. it calls `rro_page_update`;
4. it sends the Judge's commands into the command queue.

It pauses when the tab goes to the background (`visibilitychange`). The player resumes when they come back. It ends when the transport has ended, and no longer reads the engine after that. It counts the Engine Events dropped by the engine, the worklet facade and the queue: the Judge carries on without them, and the Performance remains valid.
