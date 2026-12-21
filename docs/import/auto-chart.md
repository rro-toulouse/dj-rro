# Home-made Mix from a single Song: Stems and Generated Charts

The shortest path to a playable custom mix (`docs/engine.md` §7.1): a single Song, separated by AI, with Charts generated from its Stems. The resulting Charts are a first draft: play them, then edit them, by hand or in REAPER.

## 1. Separate the Song: `tools/split-stems.ps1`

```powershell
powershell -ExecutionPolicy Bypass -File tools/split-stems.ps1 <morceau.mp3> [-Mix <dossier>] [-Force]
```

- **What the script does.** Demucs v4 (model `htdemucs`, the 4-stem engine of Ultimate Vocal Remover) separates the Song into four stems. The script distributes them as follows:

  | Stem | Content | Why |
  |---|---|---|
  | `green.flac` | vocals | one side of the Crossfader isolates the vocals |
  | `blue.flac` | other (melody, guitars, synths…) | the other side isolates the instrumental |
  | `red.flac` | drums + bass | always audible (ADR 0005): the rhythm never cuts out at the Crossfader |

- **Format.** The Stems are 24-bit FLAC, 48 kHz, stereo, and all have the same duration. The script creates `mix.json` if it is missing, with the file name as the title: title and artist need correcting.
- **Folder.** By default, `%APPDATA%\rro\mixes\<nom du fichier>`, the folder the game reads.
- **Prerequisites.** `python -m pip install demucs`, preferably with torch and CUDA, and ffmpeg on the PATH (`winget install Gyan.FFmpeg`).

## 2. Generate the Charts: `tools/auto-chart.py`

```powershell
python tools/auto-chart.py <dossier-du-mix> [--bpm <bpm>] [--difficulty <d> ...] [--force]
```

The tool writes `chart_<d>.json` for the five Difficulties, or for those given by `--difficulty`. It refuses to replace a Chart without `--force`. Prerequisite: `python -m pip install librosa`.

**The grid**
- **Constant tempo.** The BPM comes from a linear fit of the beats detected in `red`. `--bpm` forces it when detection goes wrong, for example at double or half.
- **Phase.** The one that maximises the onsets of `red`, in 2 ms steps.
- **First downbeat.** The position where the kick drum (`red` below 150 Hz) hits hardest.

**Sections** last 8 bars. They are named after the presence of vocals and the energy: `Intro`, `Couplet`, `Refrain`, `Instru`, `Outro`. The 8-bar blocks do not necessarily follow the Song's real structure: the names need reviewing.

**The Crossfader** follows the same part at every Difficulty:
- centre at the start and at the end;
- `green` when the vocals dominate, `blue` without vocals;
- green / blue cuts on beats 1 and 3 in `Refrain` Sections;
- back to centre one bar in four, and on Scratch Zones.

**Taps**
- They fall on the grid, on the Lane whose onset exceeds its own threshold the most.
- There is at most one per beat.
- There is never a green or blue tap in a Scratch Zone (`docs/engine.md` §7.2).

**Scratches** are placed in one-bar Scratch Zones, on the Lane most present at that moment.

**Zones**
- Euphoria at the start of every other `Refrain`.
- Filter on `blue` at the end of `Instru` Sections, and also at the end of `Refrain` Sections in Hard and Expert.
- Forced centre on the exits from the centre.

## 3. Densities per Difficulty

Densities are in notes per beat:
- crossfade density does not change from one Difficulty to another;
- tap density goes from about 0.2 in Beginner to 0.5 in Expert;
- the forced centre covers the exits from the centre in the low Difficulties.

| Difficulty | Taps per beat | Tap grid | Scratch Zones | Scratches in a Zone | Forced centre |
|---|---|---|---|---|---|
| beginner | 0.18 | quarter notes | 1 per 16 bars | 1 held, « any » | all exits |
| easy | 0.20 | quarter notes | 1 per 8 bars | 2 held, « any » | all exits |
| medium | 0.24 | eighth notes | 1 per 8 bars | 2 held, « any » | 2 exits in 3 |
| hard | 0.42 | eighth notes | 2 per 8 bars | 4 quarter notes, up / down | none |
| expert | 0.48 | eighth notes | 2 per 8 bars | 8 eighth notes, up / down | none |

## 4. Validate and play

```powershell
cargo run -p rro-cli -- play "<dossier-du-mix>" --difficulty <d>
```

An invalid Chart is rejected on load, naming the rule at fault. A Mix that loads appears in the game's menu.

## 5. The Rust port

`rro_import::chart_genere` ports `tools/auto-chart.py`, for the Import in the game (ADR 0016). Same rules, same settings. Until it replaces the script, a change to one goes into the other.

- **Input.** The PCM of the three Stems, 48 kHz stereo. `StemMono::depuis_stereo` reduces each one to 22,050 Hz mono: the PCM can be freed at once.
- **Two steps.** `Analyse::nouvelle` does the long part once. `changer_bpm` and `chart` are immediate.
- **Doubtful tempo.** `tempo_instable()` is true when the detected beats deviate from a constant tempo by more than 10 % of a beat (RMS). The tempo of the Song varies, or a passage without drums misled the detection: in both cases, the BPM needs checking.
- **Refusals.** No tempo found in `red` and no forced BPM, a forced BPM outside 20 to 400, less than one bar, Stems of different lengths.

**In the browser.** `rro_page.wasm` exposes it (`docs/web/page.md`, « Generating Charts »), and `web/src/import/atelier-charts.ts` runs it in a Web Worker.

**Speed and memory**, measured once on a synthesised 10-minute Mix in headless Chrome 159 on the development machine (i9-14900KF, 2026-12-21): about 16 s from the first Stem to the five Charts (7 s to add the Stems, 9 s to analyse, in the Worker), then 30 ms to change the BPM. The WASM memory reaches 601 MiB and keeps it until `fermer()`.

**Tests.** `engine/rro-import/tests/chart_genere.rs` compares the five Charts with those of the script, on three synthesised Mixes: BPM within 0.1, phase within 10 ms, same Sections, counts within 5 % and at least 90 % of the Notes and Zones found again within 10 ms.

To redo the references after a change to the script, write the Stems, run the script on each folder, then copy its Charts into `engine/rro-import/tests/chart_genere/references/`:

```powershell
$env:RRO_STEMS = "$env:TEMP\rro-refs"; cargo test -p rro-import --test chart_genere ecrire_les_stems -- --ignored
```

```powershell
foreach ($m in 'chanson', 'instrumental', 'court') { python tools/auto-chart.py "$env:TEMP\rro-refs\$m" --force }
```

To compare on real Mixes, put copies in one folder, run the script on each, then:

```powershell
$env:RRO_MIXES = "<folder>"; cargo test --release -p rro-import --test chart_genere vrais_mix -- --ignored --nocapture
```
