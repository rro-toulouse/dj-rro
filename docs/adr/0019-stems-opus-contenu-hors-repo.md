# Opus Stems for shipped content, audio outside the repo

The native format (ADR 0006) now accepts Stems in Opus (`.opus`) alongside FLAC. The browser decodes them.

The Mixes shipped with the game, around ten Songs provided with their rights, are distributed in Opus: about 5 MB per Stem, against 100 to 150 MB per Mix in 24-bit FLAC. The FLAC masters stay outside the repo.

**Where the audio is**:
- The repo contains only the `mix.json` files, the Charts and the metadata, which are small and readable in a diff.
- For the container, the audio is published as an attachment to a GitHub Release.
- For the demo, it is on Cloudflare R2, loaded on demand.
- A script fetches the audio of each Mix and checks its fingerprint (ADR 0017).

**Licences**:
- Each Mix gives its licence in its `mix.json`, and `CREDITS.md` lists them all.
- `content/LICENSE` covers the content, separately from the code licence (ADR 0009).
- The target is CC BY 4.0 or CC BY-SA. Failing that, a written permission that covers redistribution in an open source project and splitting into Stems.

**Charts**: they are generated automatically, then edited by hand. They serve as a quality reference for the Generated Chart.

**Rejected alternatives:**
- **FLAC everywhere**: 1 to 1.5 GB to download for ten Songs.
- **Git LFS**: its bandwidth quota is limited on a public repo.
- **Ogg Vorbis or MP3**: Opus gives better quality at the same bitrate, and all the targeted browsers decode it.

Consequence: `symphonia` does not decode Opus. The native test bench (`rro-cli`) will read Opus through a dependency to be justified, or will make do with the FLAC masters.

Amends ADR 0006 (FLAC Stems) and ADR 0009 (scope of the licence).

Source: grill of the web port and publication (2026-12-07).

**Amendment of 2026-12-08 (M19 grill)**: the audio of the Shipped Mixes is no longer published as a GitHub Release attachment, but in a single public R2 bucket, served on `content.dj-rro.party`. This bucket is the source of the `docker build` (`tools/fetch-content`, which checks the Fingerprint and puts the audio into the image) and the origin of the demo's audio. Two reasons:
- as long as the repo is private, a Release attachment can only be downloaded with a token;
- the download redirects to an origin that sends no CORS headers, and COEP blocks it in the browser.

The demo loads the audio by `fetch()` in CORS mode, with a CORS rule on the bucket: CORP is not needed.

**Amendment of 2026-12-08 (M17 grill)**:
- **Encoding**: stereo Opus, 48 kHz, 128 kbit/s per Stem, about 11 MB for a 4-minute Mix. A comparative listening test against 160 kbit/s, on 2026-12-10, showed no audible difference. The bitrate is frozen: the Fingerprint is computed on the `.opus` files (ADR 0017), and re-encoding would make a new Mix.
- **Sources**: the artist's tracks first, otherwise the Separation of a single file. FLAC, WAV, or MP3 of at least 256 kbit/s if there is no lossless master. The source is noted in `CREDITS.md`.
- **Licences**: CC BY 4.0, CC BY-SA 4.0, or a written permission that names redistribution, splitting into Stems, modification and use in a public game. Neither NC nor ND: ND forbids splitting, and NC does not fit with a public demo. Permissions stay outside the repo. Charts follow the licence of their Song. `content/LICENSE` refers to the licence of each Mix, without imposing a single one.
- **Layout**:
  - `content/<slug>/` contains the `mix.json` and the Charts;
  - `content/manifeste.json` gives, for each Shipped Mix, its Fingerprint, its metadata, its licence, its Chart Fingerprints and its size;
  - on R2, the audio is stored by Fingerprint (`<empreinte>/{green,blue,red}.opus`, `samples/NN.wav`), hence immutable;
  - `tools/publish-content` computes the Fingerprints, pushes the audio and regenerates the manifest;
  - the CI checks that the manifest matches the repo's Charts.

**Amendment of 2026-12-10**: **CC0 1.0** (`CC0-1.0`) is added to the accepted licences. It is a dedication to the public domain: it allows redistribution, splitting into Stems, modification and use in a public game, without conditions. The first Shipped Mixes (Ascend, Lost Utopia, Starting Over) are under CC0. Attribution is not required, but `CREDITS.md` and the `mix.json` still cite the author and the source.
