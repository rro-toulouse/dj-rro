# Importing three separated Stems

"Import three Stems" on the Library screen makes a Mix from three files that are already separated, one per Lane (ADR 0016). Any format that `decodeAudioData` reads.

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

**Tests.** `web/tests/import/importer-stems.test.ts` (refusals leave nothing behind), `web/e2e/import-stems.e2e.ts` (three files become a Mix that plays to the end).

**10-minute Mix**, measured once in headless Chrome on the development machine (i9-14900KF, 2026-12-21), from three 16-bit WAV files: Import 24 to 31 s, loading the Performance 2.5 s, peak private memory of the tab's process 1,741 MiB over the Import and the first 10 s of play.
