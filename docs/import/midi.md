# Importing a MIDI Chart (REAPER)

`rro-cli chart-from-midi <chart.mid> <dossier-du-mix> --difficulty <d> [--force]` converts a Chart charted in REAPER (standard MIDI file, format 0 or 1) into the Mix's `chart_<d>.json`, then reloads the Mix at that Difficulty. An existing `chart_<d>.json` is only replaced with `--force`; if the Mix does not load with the new Chart, the old one stays in place.

Code: `engine/rro-import/src/midi.rs`. The MIDI is translated into Chart Events numbered after the dj-rro MIDI table (below), then converted by `engine/rro-import/src/chart.rs`, which applies the Held Note threshold, the corrections (Scratch Zone extended under a scratch that goes beyond it, Green or Blue tap dropped under a scratch) and the validation of the native format. Warnings and rejections name the MIDI note: `note 4 au tick 1920 (mesure 2, temps 1)`.

## Time

- Ticks are converted to µs with the file's tempo map (ticks per quarter note from the header; an SMPTE division is rejected). With no tempo event at tick 0, the default MIDI tempo applies: 120 BPM.
- Each tempo (including the implicit one at tick 0) gives a **tempo Marker**: `beat_us` = µs per quarter note, as the file writes it.
- Bars are 4/4: time signatures are ignored.
- A tap Note, scratch Note or freestyle cue that lasts more than 1/16 of a bar, i.e. more than a quarter of a quarter note (240 ticks at 960 per quarter note), becomes a **Held Note**. The duration is counted in ticks, whatever the tempo. A shorter Note is instantaneous.
- **Lead-in**: a tempo at tick 0 that the next tempo repeats identically, before any note and any Section, does not make a tempo Marker. It places the Chart's first beat away from zero, as `chart-to-midi` writes it.

## MIDI notes: the dj-rro MIDI table

The MIDI note number selects the Chart Event. In REAPER, these are the lowest notes (0 = C-1 in REAPER's convention, C4 = 60). Channel and velocity only matter for notes 12 to 14, 16 and 22.

| Note | Chart Event | Channel | Velocity |
|---|---|---|---|
| 0 / 1 / 2 | tap Green / Blue / Red | — | — |
| 3 / 4 | scratch up Green / Blue | — | — |
| 5 / 6 | scratch down Green / Blue | — | — |
| 7 / 8 | scratch any direction Green / Blue | — | — |
| 9 / 10 / 11 | crossfade Blue / centre / Green | — | — |
| 12 / 13 / 14 | FX Zone Green / Blue / Red | — | the effect (below) |
| 15 | Euphoria (Red) | — | — |
| 16 | Sample Zone | 1 Green, 2 Blue, 3 Red | sample number (`samples/NN.wav`) |
| 20 / 21 | Scratch Zone Green / Blue | — | — |
| 22 | FX Zone all Lanes | — | the effect |
| 23 | Crossfader forced to centre (Red) | — | — |
| 27 / 28 / 29 | spike Green / Blue / centre | — | — |

The duration of the MIDI note gives the duration of the Zone or of the Held Note. Other numbers (17, 26, 30 to 32, 34 and above) are not imported: the report counts them by type (`0x0000001e` for note 30).

**Effect of an FX Zone** (velocity): 1 Filter, 2 BeatRoll, 3 BitReduction, 4 WahWah, 5 RingMod, 6 Stutter, 7 Flanger, 8 Robot, 9 BeatRoll auto-advance, 11 Delay. Only Filter, BeatRoll and Delay are implemented; any other effect, or any other velocity, is imported as Filter with a warning.

**Sample Zone**: a given sample can only be targeted on a single Lane; the file `samples/NN.wav` must exist (reloading the Mix checks it).

## Sections

Each marker (meta-event `0x06`, the project markers that REAPER exports) and each text (`0x01`) places a **Section Marker** at its tick, named by its text (UTF-8). Track names and other meta-events are ignored. An empty name becomes `Section N`.

## Editing a Chart in REAPER: `rro-cli chart-to-midi`

```powershell
cargo run -p rro-cli -- chart-to-midi "$env:APPDATA\rro\mixes\mon-mix" --difficulty medium -o medium.mid
```

The command loads the Mix at the Difficulty, which validates its Chart, then writes the MIDI. It only replaces an existing file with `--force`. The MIDI is format 0, at 960 ticks per quarter note:
- each tempo Marker gives a tempo and a 4/4 bar starting there;
- if the first beat is not at zero, a **lead-in** at the same tempo runs from tick 0 to that first beat: in REAPER, the grid then falls on the Chart's beats;
- each Section gives a marker;
- Notes and Zones follow the table above. An instantaneous Note lasts a sixty-fourth note (60 ticks).

The round trip through `chart-from-midi` gives the Chart back. The only difference is the rounding of the first beat to the nearest tick (a tick lasts about 0.5 ms): the whole Chart is then shifted by that much. On Ascend, the shift is 0.14 ms.

In REAPER:
1. Insert `medium.mid` at the start of the project (Insert > Media file) and accept importing the tempo map.
2. Insert the three Stems (`green`, `blue`, `red`) at 0 s, on three tracks.
3. Edit the notes on the grid, and the Sections in the project markers.
4. Export (below), then read back:
   ```powershell
   cargo run -p rro-cli -- chart-from-midi medium.mid "$env:APPDATA\rro\mixes\mon-mix" --difficulty medium --force
   ```

## Exporting from REAPER

1. Project aligned on the Stems at 0 s, with the Mix's tempo map: the one `chart-to-midi` imports or, for a new Chart, the mix's BPM with the first beat at 0 s.
2. One MIDI track per Difficulty (or one project per Difficulty), notes following the table above.
3. Sections: project markers.
4. File > Export project MIDI…: tick the export of project markers; export the Difficulty's track and the tempo track.

## What is rejected

A file that is not standard MIDI, format 2, SMPTE division, truncated file, note without note-off, Sample Zone on a channel other than 1 to 3 or sample targeted on two Lanes, and anything the validation of the native format rejects (`docs/engine.md` §7.2).
