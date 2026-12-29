# The dj-rro engine

This document describes the engine as the code implements it: `engine/rro-core` (the engine), `engine/rro-adapters` (native format, effects, Input Devices), `engine/rro-import` (MIDI import) and `engine/rro-judge` (the Judge). Values quoted here are the code's defaults; where the code and this document disagree, the code wins. Vocabulary: `CONTEXT.md`. Decisions: `docs/adr/`.

## 1. Overview

- **The engine** (`rro-core`) reads a Mix, plays its Stems through two Decks and publishes Engine Events. It depends on no adapter, no audio API and no hardware, and makes no network call.
- **The Judge** (`rro-judge`) lives outside the engine (ADR 0001): it reads the Notes of the Timeline and the Engine Events, judges, keeps the score, and drives the engine only through two commands, `SetEuphoria` and `TriggerRewind` (ADR 0008).
- **Ports** are traits in `rro-core`: `AudioBackend`, `AudioDecoder`, `MixSource`, `SettingsStore`, `InputDevice` and `Effect`. Their implementations live in `rro-adapters`.
- **Two hosts** run the engine:
  - the web game, through the WASM facade `rro-web` in the AudioWorklet, with `rro-page` (the Judge and the Timeline) on the main thread (ADR 0013 to 0015);
  - the `rro-cli` test bench, natively with cpal (`play`) or offline (`render`).

### 1.1 Threads and queues

`channel(config)` creates the pair `Controller` (control thread) and `Renderer` (audio thread). They communicate only through lock-free SPSC queues (`rtrb`):

| Queue | Direction | Capacity | When full |
|---|---|---|---|
| Commands | control → audio | 256 | `send` returns `QueueFull` |
| Ready Mix | control → audio | 1 | `submit` hands the Mix back to the caller |
| Replaced Mixes | audio → control | 2 | the swap waits for a free slot |
| Snapshots | audio → control | 64 | dropped, harmlessly |
| Engine Events | audio → control | 1,024 | dropped and counted (`events_dropped`) |

`Renderer::render` never allocates, never frees and never takes a lock. A new Mix is decoded on the control thread, then swapped in at the start of a buffer; the old one goes back through the return queue and `Controller::collect` frees it off the audio thread. Effects are built before the output starts (`channel_with_effects`), with preallocated buffers.

### 1.2 Order of a buffer

On each call to `render`:

1. swap in the ready Mix, then apply commands in the order they were sent;
2. Scratch of each Deck (engage, continue or leave);
3. Crossfader Overrides driven by the Chart (Rewind, Euphoria, forced centre);
4. active FX Zones;
5. scheduled sampler starts;
6. frame-by-frame rendering;
7. Rewind gesture detection;
8. publication of Engine Events, then of the snapshot.

Commands therefore only take effect at the start of a buffer: their granularity is the buffer size.

## 2. Time and transport

### 2.1 Units

- **Internal rate**: 48,000 Hz (`SAMPLE_RATE`), interleaved stereo, `f32` samples. The engine never resamples: a Stem or sample that is not 48 kHz stereo is rejected at load time.
- **Positions**: frames at 48 kHz, signed integers. Microseconds are only used at the boundaries (Chart JSON, facades): `frames_from_us` and `us_from_frames` round to nearest, half away from zero (1 frame = 125/6 µs).
- **Buffer size**: 128 frames, the AudioWorklet block size; `rro-cli` also asks cpal for 128 frames and renders offline in blocks of 128.

### 2.2 Output Clock and Song Position

- **Output Clock**: frames rendered since the `Renderer` was created. It advances on every frame, whatever the transport state, and never goes back.
- **Song Position**: while playing, it derives from the Output Clock through an anchor, `song_origin + (output_clock − output_frames_at_origin)`. Play, Seek and the end of a Rewind reset the anchor. When stopped, paused or ended, it is frozen.
- **Published Song Position**: the position the player hears. While playing, the snapshot publishes the rendered position minus the output latency reported by the backend (`set_output_latency_frames`, 0 offline) and minus the audio calibration offset. During the Rewind effect, it is the position of the Rewind head.
- **Pre-roll**: 2 s by default (96,000 frames, `DEFAULT_PREROLL_FRAMES`). A loaded Mix starts at `−preroll_frames`; the Stems are silent there, but the Timeline and the Beat Grid already run.

### 2.3 Transport

| State | Audio | Song Position |
|---|---|---|
| `Stopped` | silence | frozen (on load: start of the Pre-roll) |
| `Playing` | rendered | advances with the Output Clock |
| `Paused` | silence | frozen, the Output Clock advances |
| `Ended` | silence | frozen at the end of the Stems |

- **Play** starts or resumes from the frozen position; no effect without a Mix, while playing, or when `Ended`.
- **Pause** freezes the position; no effect when not playing.
- **Seek** is clamped to [−Pre-roll; end of the Mix]. It cancels a Rewind in progress and cuts the sampler voices. A Seek to the end (or beyond) moves to `Ended`; a Seek from `Ended` to an earlier position resumes playback.
- **End of the Mix**: when the Song Position reaches the length of the Stems, the transport moves to `Ended` and publishes `MixEnded`.
- **Loading**: a new Mix puts the transport back to `Stopped` at the start of the Pre-roll, cuts the sampler and forgets the Rewind of the previous Mix.

### 2.4 Latency and calibration

`SetOffsets { audio, video }` (in frames): `audio` delays the heard position, on top of the output latency; `video` is only published, for the display. On native hosts, offsets are stored in µs in the `"calibration"` section of the settings (`LatencyCalibration`).

Input Engine Events (buttons, Crossfader zone, platter direction, Euphoria button) are stamped with the heard position of the start of the buffer: the player reacts to what they hear.

## 3. Mixing

### 3.1 Signal chain of a frame

For each frame while playing, at a non-negative Song Position:

1. the Green and Blue Decks read their Stem; the Red Stem is read directly at the Song Position (it has no Deck);
2. each Lane's sampler voice is added to that Lane's sound;
3. each Lane's effect processes its sound;
4. sum: `green × gain_green + blue × gain_blue + red`. The Red Stem does not go through the Crossfader (ADR 0005);
5. the `all` effect processes the sum;
6. master bus headroom: fixed gain of −6 dB (×0.5011872).

During the Pre-roll, the frame is silent.

### 3.2 Crossfader

Position in [−1; +1]: −1 = Green Deck only, +1 = Blue Deck only (ADR 0004).

- **"Cut" curve**: both Decks at 0 dB over almost the whole travel. Near one end, the opposite Deck's gain ramps down linearly over 0.10, then is exactly 0 in a 0.05 dead zone. The Blue Deck is thus cut at positions ≤ −0.95 and full at positions ≥ −0.85; symmetrically for the Green Deck.
- **Gain smoothing**: first-order low-pass with a 3 ms time constant, against clicks. The per-frame coefficient is `1 − e^(−1 / (τ · 48,000))`.
- **Player position**: that of the last Turntable State received, clamped to [−1; +1]; a non-finite value is ignored.
- **Overrides**: three sources, by decreasing priority: Rewind, Euphoria, forced centre. The highest-priority active one sets the position. Any position set, changed or released by an Override is reached through a position smoothing with a 20 ms time constant, until within 10⁻⁴ of the target; after that, the player position applies directly again.
  - **Rewind**: for 3 s after the jump to the Checkpoint, the Chart's crossfade target.
  - **Euphoria**: while the application has it on (`SetEuphoria(true)`), the Chart's crossfade target.
  - **Centre**: 0 inside a Forced Center Zone.
- **Chart crossfade target** at a position: that of the last crossfade Note at or before that position (Green −1, centre 0, Blue +1); the centre before the first Note, or with no Note.
- **Discrete zone** (`CrossfaderZone`, for the Judge): Green, Centre or Blue, with a 0.5 threshold and 0.05 hysteresis. An outer zone is entered beyond 0.55 in absolute value and left below 0.45; a jump from one end to the other does not go through the centre. The snapshot gives the zone of the effective position; the `CrossfaderZone` Engine Event gives the player's, without Overrides.

### 3.3 Decks and Scratch

A Deck (Green or Blue) has two modes:

- **`Play`**: it follows the Song Position exactly, at rate 1, without interpolation;
- **`Scratch`**: the platter drives its rate (varispeed, ADR 0003).

**Scratch condition**, checked at the start of each buffer: playing, no Rewind in progress, Song Position inside a Scratch Zone of the Lane, Lane button held. Outside this condition, moving the platter does not change the audio.

- **Target rate**: Platter Speed / 0.4 rev/s. A Platter Speed of 0.4 rev/s gives normal speed; a negative speed plays backwards.
- **Smoothing**: the Deck rate follows the target rate through a first-order low-pass with a 20 ms time constant, applied every frame.
- **Reading**: cubic Hermite (Catmull-Rom) interpolation over four frames; silence outside the Stem. At an integer position, the result is exactly the sample.
- **Entry**: the Deck starts from its current position and rate, without a jump.
- **Exit**: back to `Play` at the Song Position, with a 5 ms linear crossfade from the scratched head, which keeps its last rate during the fade.

The snapshot publishes, for each Deck, its mode, its position (shifted like the published Song Position) and its smoothed rate.

## 4. Gestures and Rewind

### 4.1 Platter direction

Published to the Judge by the `ScratchMotion` Engine Event: `Up` above 0.15 rev/s (clockwise), `Down` below −0.15 rev/s, `Still` when the speed falls back below 0.10 rev/s in absolute value (threshold minus a 0.05 hysteresis). Switching directly from one direction to the other does not go through `Still`.

### 4.2 Rewind gesture

While playing, outside Scratch and Rewind, the engine adds up the frames rendered with a Platter Speed below −1.0 rev/s. After 100 ms (4,800 frames), it publishes `RewindGesture` once, at the exact position where that duration is reached. The speed must go back above the threshold for a new gesture to count. The engine does not decide on the Rewind: the application (the Judge) asks for it with `TriggerRewind` if the gauge allows.

### 4.3 Rewind

`TriggerRewind` is ignored when not playing or while a Rewind is in progress. Otherwise:

1. **Checkpoint**, chosen immediately: the start of the current Section, or of the previous one if the Song Position is less than 2 s past the start of the current Section (and there is one). Before the first Section, or with no Section, the start of the Mix (0).
2. The Decks go back to `Play` without a fade; the sampler is cut.
3. **Rewind effect**, 600 ms: a shared head reads the three Stems backwards, through the Crossfader and the headroom, at a rate that goes linearly from −1 to −4.
4. **Jump**: the Song Position restarts from the Checkpoint on the next frame. The tail of the Rewind head fades out over 5 ms, at its last rate. `RewindDone` is published with the Section index (none for the start of the Mix).
5. **Rewind Override** for 3 s of playback (section 3.2).

No Chart Event is crossed while rewinding: after the jump, only the range played from the Checkpoint publishes Engine Events.

### 4.4 Euphoria

The engine knows only two things about it: the button (each press and release publishes `EuphoriaButton`) and the `SetEuphoria` command, which turns the Euphoria Override on or off. The gauge, the duration and the decision belong to the Judge (section 10).

## 5. Effects

An FX Zone applies an effect to one Lane, or to the whole mix (an `all` Zone, carried by the Red Lane). Four slots (Green, Blue, Red, `all`) each have their own Filter, BeatRoll and Delay (`rro_adapters::effects::bank`). Without an effect bank, FX Zones let the sound through.

### 5.1 Common behaviour

- **Parameter**: taken from the endless effects dial. The engine keeps only its changes: each change, taken along the shortest path (including the wrap from 1 to 0), is added to the parameter, clamped to [0; 1]. It starts at 0.5; the first state received only serves as a reference.
- **Entering a Zone** resets the effect (delay line, loop, filters).
- **Fade**: on entering and leaving a Zone, the weight of the processed sound moves linearly from 0 to 1 (or 1 to 0) over 5 ms. At zero weight, the effect is not called.
- **Beat Grid**: each effect receives the beat length and the position within the beat at the frame being processed.

### 5.2 Filter

Low-pass from parameter 0 to 0.5, transparent at 0.5, high-pass from 0.5 to 1.

- Second-order biquads (the classic "Audio EQ Cookbook" formulas), Q = 1/√2.
- Low-pass cutoff from 200 Hz (parameter 0) to 20 kHz (parameter 0.5), high-pass cutoff from 20 Hz (0.5) to 5 kHz (1), on a logarithmic scale; every cutoff is capped at 95% of the Nyquist frequency.
- Parameter smoothed by a 10 ms low-pass.
- Both filters run all the time. Within ±0.05 of 0.5, the output blends progressively between the dry sound (alone at 0.5) and the filter on the target side, to avoid a phase jump.

### 5.3 BeatRoll

Repeats a slice aligned on the Beat Grid.

- **Start point**: the first frame after a quarter beat of the grid, following entry into the Zone or a Song Position jump. Before it, the sound passes through unchanged.
- **Capture**: one quarter beat from that point, recorded once.
- **Loop length** by parameter: 1/4 beat below 0.25, 1/8 below 0.5, 1/16 below 0.75, 1/32 above. All of them divide the quarter beat, so the loop stays aligned. A change of step only takes effect at the next loop point.
- **Loop point**: 2 ms crossfade (at most half a loop) between the continuation of the slice and the start of the loop.
- **Buffer**: preallocated for a quarter beat at 60 BPM; at slower tempos, the loop is capped at that length.
- Without a Beat Grid, the sound passes through unchanged.

### 5.4 Delay

An echo one quarter beat later, synced to the Beat Grid.

- Feedback delay line: `line[n] = x[n] + fb · line[n − D]`, output `x[n] + 0.5 · line[n − D]`. The dry sound stays at full level.
- Feedback from 0 (parameter 0) to 0.9 (parameter 1), linearly.
- Delay D = one quarter beat, read with linear interpolation to follow a fractional grid; line preallocated for 60 BPM, delay capped at that length.
- Without a Beat Grid, the sound passes through unchanged.

## 6. Freestyle sampler

Inside a sample Zone, pressing the Lane button triggers the Zone's sample (`samples/NN.wav`, number 1 to 99).

- **Quantization**: the start is scheduled on the next sixteenth note (1/4 beat) of the Beat Grid; exactly on a sixteenth, it starts immediately. Without a Beat Grid, it starts at the beginning of the buffer that handles the press.
- **One voice per Lane**: retriggering fades the old voice out over 5 ms.
- The voice is added to its Lane's sound, before the effect and the Crossfader (section 3.1).
- When not playing, or during a Rewind, a press is ignored. A Seek, a Rewind or a new Mix cut the voices and the scheduled starts.
- Each start publishes `SampleTriggered`, at the position where the sound starts.

Samples are decoded with the Mix at load time: voices only read, nothing is allocated on the audio thread.

## 7. Chart and Timeline

### 7.1 Native format

A Mix is a folder (ADR 0006):

- `mix.json`: `{"format": 1, "title": …, "artist": …}`; unknown fields are ignored;
- three Stems, `green`, `blue` and `red`, as `.flac` or `.opus`, the same codec for all three, 48 kHz stereo; two files for the same Lane are rejected;
- one `chart_<difficulty>.json` per Difficulty (`beginner`, `easy`, `medium`, `hard`, `expert`);
- freestyle samples, `samples/NN.wav`, 48 kHz stereo.

The length of the Mix is the length of its Stems.

### 7.2 Chart JSON

```json
{ "format": 1,
  "markers": [ { "type": "tempo", "start_us": 0, "beat_us": 500000 },
               { "type": "section", "start_us": 0, "name": "intro" } ],
  "notes":   [ { "type": "tap", "lane": "red", "start_us": 2000000 } ],
  "zones":   [ { "type": "scratch", "lane": "green", "start_us": 2000000, "end_us": 6000000 } ] }
```

Validation is strict: an unknown type, Lane, target or direction is an error, which names the array (`marker`, `note`, `zone`) and the index of the item.

**Markers**

| Type | Fields | Rules |
|---|---|---|
| `tempo` | `beat_us`: length of a beat | `beat_us` > 0 |
| `section` | `name` | non-empty name |

Two Markers of the same type do not share a position. Every `start_us` is in [0; length of the Mix).

**Zones** (`start_us` < `end_us`, within the length of the Mix)

| Type | Lane | Field |
|---|---|---|
| `scratch` | `green` or `blue` | |
| `fx` | `green`, `blue`, `red` or `all` | `effect`: `filter`, `beatroll` or `delay` |
| `sample` | `green`, `blue` or `red` | `sample`: 1 to 99 |
| `euphoria` | `red` | |
| `forced-centre` | `red` | |
| `freestyle-crossfade` | `red` | |

Two overlapping Zones are rejected when they target the same thing: two FX Zones on the same Lane (an `all` Zone targets every Lane), two sample Zones on the same Lane, or two Zones of the same type on the same Lane.

**Notes**

| Type | Fields | Held (`end_us`) |
|---|---|---|
| `tap` | `lane`: `green`, `blue` or `red` | yes |
| `scratch` | `lane`: `green` or `blue`; `direction`: `up`, `down` or `any` | yes |
| `crossfade` | `target`: `green`, `centre` or `blue` | no |
| `spike` | `target`: `green`, `centre` or `blue` | no |
| `freestyle` | `target`: `green` or `blue` | yes |

- A scratch Note falls inside a Scratch Zone of its Lane, end included.
- Only a Red tap may coincide with a scratch.
- Two Notes of the same type, at the same position, on the same Lane or with the same target are rejected; so are two crossfades at the same position.
- `end_us` comes after `start_us` and stays within the length of the Mix.

### 7.3 Timeline

The loaded Chart becomes a Timeline, in frames: Zones, tempo Markers, Sections, crossfade Notes and play Notes, sorted by position. Everything is built at load time.

- **Beat Grid**: each tempo Marker holds from its position to the next one; the first one also extends backwards, into the Pre-roll. Beats are computed on the fly from the exact position (fractional beat length), rounded to the frame: no drift. Without a tempo Marker, there is no Beat Grid.
- **Play Notes**: the engine does not use them; it passes them on to the Judge and the highway.
- **Freestyle Crossfade Zone** and **Euphoria Phrase**: the engine reports them (Engine Events) without changing the audio.

### 7.4 MIDI import

`rro-import` converts a MIDI Chart to a JSON Chart, and back (`rro-cli chart-from-midi`, `chart-to-midi`). The note table, the held-Note threshold (1/16 of a bar) and the corrections applied are described in `docs/import/midi.md`.

## 8. Engine Events

An Engine Event has a kind and a position, in Song Position frames. They are published at the end of the buffer, in a fixed order:

1. Euphoria button changes, then the other input Engine Events, at the heard position of the start of the buffer;
2. while playing, what was crossed during the buffer, each kind sorted by position: Zone exits, Section starts, Zone entries, Beat Grid beats, sample starts;
3. the Rewind gesture, the end of the Rewind, the end of the Mix.

| Kind | Position |
|---|---|
| `Beat` | the Beat Grid beat |
| `SectionStart(index)` | the Section's Checkpoint |
| `ZoneEnter { kind, lane }` / `ZoneExit { kind, lane }` | start / end of the Zone |
| `MixEnded` | the length of the Mix |
| `RewindGesture` | where the gesture duration is reached |
| `RewindDone(index)` | the Checkpoint |
| `EuphoriaButton(pressed)` | start of the buffer, heard position |
| `ButtonDown(lane)` / `ButtonUp(lane)` | same |
| `CrossfaderZone(zone)` | same; the player's zone, without Overrides |
| `ScratchMotion(direction)` | same |
| `SampleTriggered(n)` | where the sample's sound starts |

Between two publications, the engine keeps at most 8 Euphoria button changes and 32 other input Engine Events; beyond that, as when the queue is full, they are dropped and counted in `events_dropped`.

## 9. Input Devices

An Input Device produces Turntable States that are already normalized; the engine only knows these states.

| Field | Unit |
|---|---|
| `platter_speed` | Platter Speed, rev/s, signed (+ = clockwise) |
| `buttons` | logical bits: Green, Red, Blue, Euphoria, Plus, Minus |
| `crossfader` | [−1; +1] |
| `effects_dial` | [0; 1], endless |
| `timestamp_us` | acquisition timestamp (not used by the engine) |

The last state received wins. `InputPump::poll` reads each Input Device for up to 64 states per call and sends them to the `Controller`. The adapters (keyboard, MIDI, Wii and PS3 turntables) and turntable calibration are described in `docs/hardware/`.

## 10. Judge

The Judge (`rro-judge`) is a pure crate: no I/O, no clock, no network. Positions are in Song Position frames.

### 10.1 Judged Notes

`playable_notes` merges the Timeline's crossfade Notes and play Notes into one list sorted by start, crossfades first on equal starts; the indices of this list are those of the judgements. Crossfades and spikes that start inside a Forced Center Zone are removed: the engine holds the Crossfader at the centre there.

### 10.2 Judging

`Judge::update(events, song_position)` handles the Engine Events in order, then closes what is past.

- **Windows**: Perfect within 50 ms (2,400 frames) of the Note, Good within 100 ms (4,800 frames); beyond that, the Note is missed, at the end of its window.
- **Tap**: `ButtonDown` on the Lane; the closest unjudged Note in the window wins, the oldest on equal distance.
- **Scratch**: `ScratchMotion` in the expected direction (`any` accepts both), with the Lane button held.
- **Crossfade and spike**: `CrossfaderZone` reaching the target. A Note whose target is already the player's zone is hit as it passes. During Euphoria, the engine crossfades for the player: these Notes are hit as they pass.
- **Freestyle cue**: no gesture judges it.
- **Stray press** (`Stray`): a press with no Note to play breaks the streak, without taking points away. Holding the button inside an active Scratch Zone of the Lane, or near a scratch Note of the Lane, is not one.
- **Held Notes**: `HoldComplete` if held to the end. Releasing the Lane button breaks it (`HoldBroken`). A platter stopped for more than 100 ms breaks a held scratch, at the moment it stopped: a change of direction, which goes through a stop for about ten milliseconds, does not break it.

### 10.3 Score

- **Points**: 100 per Perfect, 50 per Good, and 25 per Beat Grid beat for each held Note in progress, all multiplied.
- **Multiplier**: ×1, then ×2, ×3 and ×4 from streaks of 8, 16 and 24 hit Notes; doubled during Euphoria or during the replayed passage after a Rewind (not cumulative). It already counts the Note that just extended the streak.
- **Streak**: reset by a Miss or a stray press, except during the replayed passage (10.5).

### 10.4 Euphoria

- A Euphoria Phrase played without a Miss adds one segment, up to 3.
- The Euphoria button, with at least one segment, spends all segments and asks for `SetEuphoria(true)` for 16 beats per segment.
- Each Beat Grid beat counts down; at zero, the Judge asks for `SetEuphoria(false)`.

### 10.5 Rewind

- **Charge**: at most one, earned by a streak of hit Notes: 20 on Beginner, 40 on Easy and Medium, 50 on Hard, 60 on Expert. A Miss or a stray press resets the count.
- **Gesture**: with a charge, `RewindGesture` spends it and asks for `TriggerRewind`.
- **Replay**: on `RewindDone`, the Notes from the Checkpoint on can be judged again. Up to the position of the gesture, the replayed passage scores double, and nothing in it affects the streak nor the count towards the next charge: no hit Note, no Miss, no stray press.

## 11. Tests and oracles

- **Golden WAVs** (`engine/tests/golden/`): a test Mix, a command script and the expected render; the offline render must match it. The same goldens run through `rro-cli render`, through the `rro-web` facade natively, and through the AudioWorklet in Chrome (Playwright).
- **Judge goldens** (`engine/tests/golden/judge/`): Engine Events and the expected judgements.
- **Real-time test** (`engine/rro-core/tests/temps_reel.rs`): an instrumented allocator checks that `render` neither allocates nor frees anything.
