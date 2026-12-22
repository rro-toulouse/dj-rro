# Importing three separated Stems

"Import three Stems" on the Library screen (under "Actions" once the Library has a Mix) makes a Mix from three files that are already separated, one per Lane (ADR 0016). Any format that `decodeAudioData` reads.

The chain is `web/src/import/importer-stems.ts`:

1. **Lanes.** Prefilled from the file names (`choix-stems.ts`): `vocals` → Green, `other` → Blue, `drums` or `bass` → Red; the player corrects them.
2. **Decoding** to 48 kHz stereo. A mono file gives two equal channels.
3. **Lengths**, before any computation: the files may differ by up to 100 ms, filled with silence; the Mix lasts 30 s to 10 min.
4. **For each Lane**, the Generated Chart workshop gets a copy of the Stem, then the Stem is encoded in Opus (`opus.md`).
5. **Five Generated Charts** (`auto-chart.md`).
6. **Check** by the player (`verification.ts`, `Verification.svelte`):
   - title and artist, prefilled from the ID3v2 tags, otherwise from the file names;
   - detected BPM, editable, with ÷2 and ×2; a change only regenerates the Charts. With no tempo found in `red`, 120 is proposed, with a warning. An unstable tempo gives a warning too;
   - 12 s of the Mix, from its first quarter, with a metronome on the Beat Grid (`metronome.ts`).

   Cancelling leaves nothing behind.
7. **Installation** through the path of the native Import (`Bibliotheque.importer`): atomicity, validation, Fingerprint, quota. Nothing is written before this step.

A title taken from the file names loses its Lane word.

One Import runs at a time, its check included, and no Performance starts meanwhile.

## Regenerating the Charts

"Regenerate Charts", under "Actions" on an imported Mix of the Library (not on a Shipped Mix) decodes its stored Stems and opens the same check screen, at the BPM of its Charts (`preparerRegeneration`). `Bibliotheque.remplacer` writes the new Mix beside the old one, then changes the entry and the Playlists in a single IndexedDB transaction: an interruption leaves the old Mix or the new one, and the startup cleanup removes the other folder. The Stems and the other files stay byte for byte; the Charts are all replaced. The Mix gets a new Fingerprint, so the scores of the old Charts no longer show (ADR 0017): the screen warns about it.

**Tests.** `web/tests/import/importer-stems.test.ts` (refusals leave nothing behind), `web/e2e/import-stems.e2e.ts` (three files become a Mix that plays to the end).

**10-minute Mix**, measured once in headless Chrome on the development machine (i9-14900KF, 2026-12-21), from three 16-bit WAV files: Import 24 to 31 s, loading the Performance 2.5 s, peak private memory of the tab's process 1,741 MiB over the Import and the first 10 s of play.

## Separating a Song

"Import a Song" takes one whole Song, separates it in the browser into the three Lanes with Spleeter 4 stems (ADR 0016; green: vocals, blue: other, red: drums and bass), then follows the Import of separated Stems.

- The length, 30 s to 10 min, is checked right after decoding, before any other computation.
- A Song already in the Library (SHA-256 of its file, kept in the entry) gives a warning.
- The model exists in two precisions, and the game only downloads the one it needs: fp16 (79 MB), or fp32 (157 MB) when the graphics adapter lacks `shader-f16` (GTX 10 series, for example), because ONNX Runtime cannot open the fp16 model there.
- Without WebGPU, or with an emulated adapter, the Separation runs on the processor in fp16: the player confirms an estimated time, or imports three Stems instead.
- The model and the WASM of `onnxruntime-web` come from the content origin at the first Import, under `modeles/<sha256>/<name>`. Their SHA-256, in `web/src/separation/modele.json`, is checked, and they are kept in the OPFS. The WASM is not shipped with the game: it is larger than the file limit of Cloudflare Pages.
- The separation runs in a Web Worker at 44.1 kHz (`web/src/separation/`), then the three Lanes are resampled to 48 kHz. Cancelling stops the Worker. Closing the tab asks for confirmation.

**Publishing the model** (manual, once per change of `modele.json`): put the eight files `{vocals,drums,bass,other}.fp16.onnx` and `{vocals,drums,bass,other}.onnx` (fp32) of [Best-Practice/spleeter-4stems-onnx](https://huggingface.co/Best-Practice/spleeter-4stems-onnx) and `ort-wasm-simd-threaded.asyncify.wasm` from `web/node_modules/onnxruntime-web/dist/` in one folder, then run `node tools/publish-model.mjs --dossier <folder>` (dry run) and add `--envoyer`. Publish before deploying a game that names new files. Until then, "Import a Song" says the model cannot be downloaded. The container image does not include the model yet.

**Tests.** `e2e/separation.e2e.ts` runs the whole chain with a fake model. With the real one, locally: `RRO_MODELE=<folder of the .onnx files> npx playwright test separation`, which requires the sum of the three Stems to give the Song back above 15 dB, Opus included. The Stems were not compared with those of Deezer's TensorFlow Spleeter. The fp32 path was measured once in Chrome on an RTX 4080 SUPER with f16 really absent (`--disable-dawn-features=use_dxc`, 2026-12-22): 60 s of synthetic audio in 6.6 s, against 6.3 s in fp16; its Lanes match those of the CPU at 43 dB or more. It was not tried on a GTX 10.
