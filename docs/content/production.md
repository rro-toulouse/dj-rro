# Content production: from a Song to a Shipped Mix

PRD M17, ticket 4 (#331) · ADR 0017, 0019 (amended) · `CONTEXT.md`: Shipped Mix, Fingerprint, Separation.

A **Shipped Mix** is provided with the game under a free licence. The repo only holds its `mix.json` and its
Charts, in `content/<slug>/`. Its audio (Stems in Opus, samples in WAV) is on the public R2 bucket
`dj-rro-content`, served at `https://content.dj-rro.party/<empreinte>/`. The manifest,
`content/manifeste.json`, links the two.

The steps, for each Song:

1. check the licence;
2. get the sources;
3. make the three Stems in 48 kHz FLAC (the masters);
4. make and edit the Charts;
5. encode to Opus;
6. publish.

## 1. Licence

Accepted licences (ADR 0019, amended):
- **CC0 1.0** (`CC0-1.0`), the public domain: attribution is not required, but the author and the
  source are cited anyway;
- **CC BY 4.0** (`CC-BY-4.0`);
- **CC BY-SA 4.0** (`CC-BY-SA-4.0`);
- **a written permission** (`LicenseRef-autorisation`). It names redistribution, splitting into
  Stems, modification (the Charts) and use in a public game.

Any **NC** or **ND** licence is refused: ND forbids splitting, and NC does not fit a public demo.
Check the licence on the artist's page, not on a rebroadcasting site.

Written permissions stay **outside the repo**. `content/CREDITS.md` only cites their existence and
their date. The Charts follow the licence of the Song.

## 2. Sources

In order of preference:
1. **the artist's tracks** (multitracks or stems), grouped into three Stems;
2. **a single file**, put through Separation (`tools/split-stems.ps1`, Demucs).

Source formats:
- **FLAC or WAV**;
- **MP3**, only at 256 kbit/s or more, and only if no lossless master exists.

The source and its bitrate are noted in `CREDITS.md`. If a lossless master arrives later, it
replaces the Mix, which creates a new Mix (new Fingerprint).

Sources and masters stay **outside the repo**, for example in `%APPDATA%\rro\mixes\<slug>\`.

## 3. The three Stems (masters)

One Stem per Lane:
- `green` and `blue`: the two Decks, which the Crossfader sets against each other;
- `red`: the rhythm, always audible (ADR 0005).

With artist tracks, group them in an audio editor. With a single file:

```powershell
powershell -ExecutionPolicy Bypass -File tools/split-stems.ps1 'D:\sources\morceau.flac' -Mix "$env:APPDATA\rro\mixes\mon-mix"
```

The masters are **FLAC, 48 kHz, stereo, all the same length**:
- `split-stems.ps1` writes this format;
- with artist tracks, resample to 48 kHz if the source is not already at that rate
  (`ffmpeg -i piste.wav -ar 48000 -ac 2 -c:a flac -sample_fmt s32 green.flac`).

## 4. Charts

1. Generated Chart: `python tools/auto-chart.py "$env:APPDATA\rro\mixes\mon-mix"` writes the
   five `chart_<difficulte>.json`.
2. Hand editing of **each Difficulty**, while playing the Mix. The edited Charts also serve as the
   quality reference for the Generated Chart (ADR 0019). The simplest tool is REAPER:
   `rro-cli chart-to-midi` exports the Chart to MIDI, and `rro-cli chart-from-midi` reads it back
   (`docs/import/midi.md`). The JSON can also be edited directly; its times are in µs.
3. Check by the engine: `cargo run -p rro-cli -- play <mix> --difficulty <d>` refuses an
   invalid Chart and names the rule.

The judgement "playable and consistent with the music" is **`manuel`** (CA-5 of PRD M17).

Then copy the Charts and the `mix.json`, with its `licence` field, into `content/<slug>/`:

```json
{
  "format": 1,
  "title": "…",
  "artist": "…",
  "licence": { "spdx": "CC-BY-4.0", "auteur": "…", "source": "https://…" }
}
```

The slug is made of lower-case letters, digits and hyphens. Add the entry `## <slug>` to `content/CREDITS.md`
(title, author, licence, source and source format). The CA-2 test
(`web/tests/contenu/licences.test.ts`) checks it.

## 5. Encoding

The shipped Stems are **stereo Opus, 48 kHz, 128 kbit/s per Stem** (VBR), about 11 MB for a
4-minute Mix. The freestyle samples stay in WAV.

```powershell
powershell -ExecutionPolicy Bypass -File tools/encode-content.ps1 "$env:APPDATA\rro\mixes\mon-mix" D:\audio-livre mon-mix
```

This command writes `D:\audio-livre\mon-mix\{green,blue,red}.opus` and `samples\NN.wav`, outside the
repo. The `-Debit` option changes the bitrate.

**The bitrate is fixed.** The Fingerprint is computed on the published `.opus` files (ADR 0017, amended):
- re-encoding a Stem changes its bytes;
- even at the same bitrate, ffmpeg picks a random Ogg serial number;
- a new encoding therefore makes a new Mix, and its scores start again from zero.

Keep the encoded folder exactly as it was published, and only re-encode to replace the Mix.

### Bitrate listening test (done on 2026-12-10)

The bitrate was chosen by a `manuel` listening test, on Ascend encoded at 128 and at 160 kbit/s:
- each Stem alone, then all three together, on headphones;
- both versions played in the game, with Scratch and effects.

No audible difference: the bitrate is **128 kbit/s**. It no longer changes, since a new encoding
would make a new Mix.

## 6. Publication

`tools/publish-content.mjs` does three things:
- it computes the Fingerprint and the Chart Fingerprints of each Mix in `content/`, from the encoded
  audio and the repo's Charts, exactly as the game does;
- it pushes the audio to R2 under `<empreinte>/<chemin>`, with
  `Cache-Control: public, max-age=31536000, immutable`;
- it regenerates `content/manifeste.json`, with the size of the audio and the duration of the Mix.

1. Dry run, which writes nothing and lists what would be pushed:

   ```powershell
   node tools/publish-content.mjs --audio D:\audio-livre
   ```

2. Publication, with a local Cloudflare token. The token has the *Workers R2 Storage* >
   *Edit* permission on the project's account (`docs/web/distribution.md`, § 5). This is a **manual step**:
   the CI never pushes.

   ```powershell
   $env:CLOUDFLARE_API_TOKEN = '<jeton>'; $env:CLOUDFLARE_ACCOUNT_ID = '<account id>'; node tools/publish-content.mjs --audio D:\audio-livre --envoyer
   ```

   The upload goes through `npx wrangler r2 object put`. A file that `content.dj-rro.party` already serves
   with the same size is not pushed again: what a Fingerprint names never changes.

3. Check, like the CI and the Dockerfile:

   ```powershell
   node tools/fetch-content.mjs
   ```

   The script downloads the audio of each Mix in the manifest into `target/contenu/<empreinte>/`. It
   recomputes its Fingerprints with the Charts in `content/` and fails on the slightest mismatch.

4. Commit `content/<slug>/`, `content/manifeste.json` and `content/CREDITS.md`, without the audio, then
   open the PR.

The audio of old Fingerprints stays on R2. Players who have it in their cache keep their Mix, and
their scores stay attached to the old Chart Fingerprints.

## CI safeguard (CA-9)

The `contenu` job of `.github/workflows/ci.yml` runs `node tools/fetch-content.mjs`. It fails if:
- a Mix in `content/` is missing from the manifest, or the reverse;
- the title, the artist or the licence of a `mix.json` differ from the manifest;
- the recomputed Fingerprint or a recomputed Chart Fingerprint differs from the manifest.

Editing a Chart changes its Chart Fingerprint and the Fingerprint of the Mix. The CI therefore stays red until
`publish-content` has republished the audio under the new Fingerprint and regenerated the manifest.

## Where the audio goes

| Where | How |
|---|---|
| Demo (`dj-rro.party`) | `config.json` gives `https://content.dj-rro.party/`; the game downloads the audio the first time a Shipped Mix is chosen (CORS). |
| Container | the `contenu` stage of the `Dockerfile` runs `fetch-content` and puts the audio in the image, under `/content/<empreinte>/`, on the same origin. |
| Dev (`npm run dev`) | `/content/` serves `content/` without the audio. The tests use the `/content-test/` fixture (golden Mix). |
