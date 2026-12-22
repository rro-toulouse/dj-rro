# Importing a Song

"Import a Song" on the Library screen (under "Actions" once the Library has a Mix) takes one whole Song, separates it in the browser into the three Lanes with Spleeter 4 stems (ADR 0016; green: vocals, blue: other, red: drums and bass), then makes a Mix from the three Stems.

## Separation

- The length, 30 s to 10 min, is checked right after decoding, before any other computation.
- A Song already in the Library (SHA-256 of its file, kept in the entry) gives a warning.
- The model exists in two precisions, and the game only downloads the one it needs: fp16 (79 MB), or fp32 (157 MB) when the graphics adapter lacks `shader-f16` (GTX 10 series, for example), because ONNX Runtime cannot open the fp16 model there.
- Without WebGPU, or with an emulated adapter, the Separation runs on the processor in fp16: the player confirms an estimated time.
- The model and the WASM of `onnxruntime-web` come from the content origin at the first Import, under `modeles/<sha256>/<name>`. Their SHA-256, in `web/src/separation/modele.json`, is checked, and they are kept in the OPFS. The WASM is not shipped with the game: it is larger than the file limit of Cloudflare Pages.
- The separation runs in a Web Worker at 44.1 kHz (`web/src/separation/`), then the three Lanes are resampled to 48 kHz. Cancelling stops the Worker. Closing the tab asks for confirmation.

**Publishing the model** (manual, once per change of `modele.json`): put the eight files `{vocals,drums,bass,other}.fp16.onnx` and `{vocals,drums,bass,other}.onnx` (fp32) of [Best-Practice/spleeter-4stems-onnx](https://huggingface.co/Best-Practice/spleeter-4stems-onnx) and `ort-wasm-simd-threaded.asyncify.wasm` from `web/node_modules/onnxruntime-web/dist/` in one folder, then run `node tools/publish-model.mjs --dossier <folder>` (dry run) and add `--envoyer`. Publish before deploying a game that names new files. Until then, "Import a Song" says the model cannot be downloaded. The container image does not include the model yet.

## From the Stems to the Mix

The chain is `web/src/import/importer-stems.ts`:

1. **For each Lane**, the Generated Chart workshop gets a copy of the Stem, then the Stem is encoded in Opus (`opus.md`).
2. **Five Generated Charts** (`auto-chart.md`).
3. **Check** by the player (`verification.ts`, `Verification.svelte`):
   - title and artist, prefilled from the ID3v2 tags, otherwise from the file name;
   - detected BPM, editable, with ÷2 and ×2; a change only regenerates the Charts. With no tempo found in `red`, 120 is proposed, with a warning. An unstable tempo gives a warning too;
   - 12 s of the Mix, from its first quarter, with a metronome on the Beat Grid (`metronome.ts`).

   Cancelling leaves nothing behind.
4. **Installation** through the path of the native Import (`Bibliotheque.importer`): atomicity, validation, Fingerprint, quota. Nothing is written before this step.

One Import runs at a time, its check included, and no Performance starts meanwhile.

## Importing a mix.json folder

"Import mix.json" takes the folder of a Mix in the native format. The folder is checked first (`Bibliotheque.examiner`), then the player confirms the title and the artist (`MixJson.svelte`): those of `mix.json`, the folder name for a missing title, or those of the Library for a Mix that is already there. They go to the Library entry; the files are copied unchanged.

## Waiting screen

While a folder is checked or added, and while Charts are regenerated, a full-screen loader (`Attente.svelte`) covers the game. It shows no progress and cannot be cancelled.

## Regenerating the Charts

"Regenerate Charts", under "Actions" on an imported Mix of the Library (not on a Shipped Mix) decodes its stored Stems and opens the same check screen, at the BPM of its Charts and with the title and artist of the Library (`preparerRegeneration`). `Bibliotheque.remplacer` writes the new Mix beside the old one, then changes the entry and the Playlists in a single IndexedDB transaction: an interruption leaves the old Mix or the new one, and the startup cleanup removes the other folder. The Stems and the other files stay byte for byte; the Charts are all replaced. The Mix gets a new Fingerprint, so the scores of the old Charts no longer show (ADR 0017): the screen warns about it.

**Tests.** `web/tests/import/importer-stems.test.ts` and `web/tests/bibliotheque/bibliotheque.test.ts`. `web/e2e/separation.e2e.ts` runs the whole chain with a fake model, from a Song to a Mix that plays to the end. With the real one, locally: `RRO_MODELE=<folder of the .onnx files> npx playwright test separation`, which requires the sum of the three Stems to give the Song back above 15 dB, Opus included. The Stems were not compared with those of Deezer's TensorFlow Spleeter. The fp32 path was measured once in Chrome on an RTX 4080 SUPER with f16 really absent (`--disable-dawn-features=use_dxc`, 2026-12-22): 60 s of synthetic audio in 6.6 s, against 6.3 s in fp16; its Lanes match those of the CPU at 43 dB or more. It was not tried on a GTX 10.
