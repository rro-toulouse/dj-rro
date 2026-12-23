# Saving local to the browser, ready for an online leaderboard

All the player's data stays in their browser:
- **IndexedDB**: scores, settings and playlists;
- **OPFS** (Origin Private File System): imported Mixes (Stems, Charts) and skin packs.

The game requests persistent storage (`navigator.storage.persist()`) and offers a zip export/import, to keep a backup or change machine. There is no account and no synchronisation.

Each Mix is identified by a **fingerprint of its content**: a hash of its Stems and Charts. Each Performance records its timestamped inputs with its score. A future online leaderboard will thus be able to tie a score to a precise Mix and replay the Performance to check it, without migrating the saves. No replay tool is planned for now.

**Rejected alternatives:**
- **A backend with accounts from v1**: contrary to ADR 0016, and useless as long as there is no leaderboard.
- **`localStorage`**: a quota of a few MB and a synchronous API, incompatible with Stems.
- **A Mix identifier taken from its title or its folder**: two different Mixes could share a score.

Consequence: editing a Chart changes the Mix's fingerprint. For a future leaderboard, it is a new Mix.

Source: grill of the web port and publication (2026-12-07).

**Amendment of 2026-12-08 (M16 grill)**:
- **Two fingerprints.** The Mix's Fingerprint (Stems, Charts and samples) identifies it in the Library. Scores are attached to the **Chart Fingerprint** (the three Stems and the Chart of one Difficulty), that is to what the Performance judges: editing a Chart orphans only the scores of its Difficulty. Freestyle samples only go into the Mix's Fingerprint, because the Judge does not see them.
- **Raw bytes.** A fingerprint is the SHA-256 of the files' bytes, not of the decoded audio nor of the canonicalised Chart: `decodeAudioData` is not guaranteed bit for bit from one browser to another. Files are taken in the order of their path (Stems green, blue, red, then the Charts by Difficulty, then the samples), each preceded by its path and its size. Re-encoding a Stem therefore changes the fingerprint.
- **A replayable Recording.** "The timestamped inputs" are not enough: a Turntable State leaves with `at = 0` and applies to the next block, and the Judge sends Euphoria and Rewind at the pace of `requestAnimationFrame`. The Recording therefore keeps:
  - all the commands applied to the engine (Turntable States, Play, Pause, Seek, Euphoria, Rewind), timestamped by the worklet at the Output Clock of the block that applied them;
  - the offsets and the output latency;
  - for each tick, the number of Engine Events read and the Song Position passed to the Judge.

  Timestamping is done in Output Clock, not in Song Position, which jumps on Rewind. An offline render of the engine and the Judge then gives back the exact score.
- **Retention.** Only finished Performances count. The history keeps all scores; the Recording is kept only for the best score of each Chart Fingerprint and for the last 20 Performances.
- **Atomicity.** An import writes into `import/<uuid>/` in the OPFS, then moves the Mix into `mixes/<empreinte>/` before adding its IndexedDB entry. At start-up, a clean-up deletes whatever remains inconsistent.

**Amendment of 2026-12-08 (M17 grill)**:
- **Fingerprint of a Shipped Mix.** It is computed as for any Mix, on the files the browser receives, hence on the published `.opus` Stems. The path of each file goes into the hash: `green.opus` and `green.flac` give different Fingerprints. The Fingerprint of the FLAC masters was ruled out, as the browser never has them and would have to take it on trust, and so was that of the decoded audio, which is not deterministic. Consequence: re-encoding a shipped Stem makes a new Mix, hence a bitrate frozen before the first publication.
- **Shipped Mixes.** Their IndexedDB entry carries `origine: "livre"`. Deleting them only empties the OPFS cache, and the zip export does not take their audio, which is downloaded again.
- **Playlists.** The `playlists` store and the Playlist Runs store (`passagesPlaylist`) arrive through the v1 → v2 migration. A Playlist references Mix Fingerprints, not Chart Fingerprints, because its Difficulty is chosen at launch. A Playlist Run references its Performances by their identifier: the scores stay in `scores`, and each Performance keeps its Recording.

**Amendment of 2026-12-22 (ADR 0022)**: there are no skin packs to store, since Skins are given up.

**Amendment of 2026-12-23 (ADR 0022)**: one exception to the rejection of `localStorage`. The step reached on the scale of slow machines is kept there: a single number, read synchronously before the first frame. It describes the machine, not a preference of the player, so it stays out of IndexedDB and of the zip export: a save imported on another machine must not bring it along.
