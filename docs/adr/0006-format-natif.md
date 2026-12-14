# Native Mix format: mix.json + FLAC + MIDI

A native Mix is a folder containing `mix.json`, three FLAC Stems, numbered WAV samples and one Chart per Difficulty. Other sources (MIDI from REAPER) are converted to this format by an importer; the runtime only reads this format. Open formats, editable in REAPER and a DAW, were preferred to an in-house binary format. This makes personal mixes easy to build and keeps the conversion code out of the runtime.

**Amendment of 2026-11-27 (PRD M6)**: the Chart is one JSON file per Difficulty (`chart_<diff>.json`, since M4), and the importer writes it directly, without going through `chart.mid`. JSON is already the format the engine reads and validates; going through MIDI would add a conversion. Editing in REAPER will go through a separate MIDI import, later.

**Amendment of 2026-11-28 (PRD M7a)**: gameplay Notes (`tap`, `scratch`, `spike`, and Held Notes through `end_us`) go into the `notes` array of the Chart JSON, without changing the `format`. The engine loads them into the Timeline and passes them on without using them; the Judge judges them (ADR 0001). A `format: 2` was ruled out: the addition is compatible, and Mixes already written stay valid.

**Amendment of 2026-12-02 (MIDI import)**: the announced MIDI import exists, `rro-cli chart-from-midi` (`docs/import/midi.md`). The Chart stays JSON: REAPER's MIDI is an editing source, converted once, that the runtime never reads. MIDI note numbers follow the table in `docs/import/midi.md`, and the MIDI is translated into neutral Chart Events so that it goes through a single conversion, the same corrections and the same validation as any other source. A second, direct conversion to JSON was ruled out: it would have meant two sets of rules to keep in agreement. The velocity carries the effect of an effects Zone and the number of a sample Zone, and the channel the Lane of a sample Zone, for lack of anything better in a MIDI note.

**Amendment of 2026-12-07 (ADR 0019)**: a Stem can also be in Opus (`.opus`). The Mixes shipped with the game are distributed in Opus, their audio outside the repo.

**Amendment of 2026-12-08 (M17 grill)**: `mix.json` does not list the Stems. Each Lane has a fixed name, `green`, `blue` or `red`, followed by `.flac` or `.opus`, and the three Stems of a Mix have the same codec. A Mix that mixes both, or that has two files for one Lane, is rejected. The `format` stays at 1. A `stems` field giving the paths in `mix.json` was ruled out: it would have changed the format for a single need, and free names would have opened cases to validate. Validation reads the Ogg/Opus header in Rust, with no dependency: channels, final granule position and pre-skip. `symphonia` does not decode Opus. Freestyle samples stay in WAV.

A `licence` field (`spdx`, `auteur`, `source`) is added to `mix.json`, without changing the `format`, because the loaders ignore unknown fields.
