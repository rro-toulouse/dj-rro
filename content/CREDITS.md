# Credits of the Shipped Mixes

Each Mix shipped with the game, `content/<slug>/`, has an entry `## <slug>` here: title, author,
licence (SPDX identifier, the one in the `licence` field of its `mix.json`), source, and bitrate of the
source if it is an MP3. The Charts follow the licence of their Song. See [LICENSE](LICENSE).

A written permission (`LicenseRef-autorisation`) is only cited by its existence and its date:
it stays outside the repo.

The test `web/tests/contenu/licences.test.ts` (CA-2 of PRD M17) checks that each Shipped Mix has an
accepted licence and its entry here.

Entry template:

```markdown
## <slug>

- Title: "…"
- Author: …
- Licence: CC0-1.0 | CC-BY-4.0 | CC-BY-SA-4.0 | LicenseRef-autorisation (written permission dated YYYY-MM-DD)
- Source: https://… (FLAC, WAV, or MP3 at … kbit/s)
```

## ascend

- Title: "Ascend"
- Author: Tricks & Traps
- Licence: CC0-1.0
- Source: https://opengameart.org/content/free-rhythm-game-music-pack-1 (WAV)

## lost-utopia

- Title: "Lost Utopia"
- Author: Tricks & Traps
- Licence: CC0-1.0
- Source: https://opengameart.org/content/free-rhythm-game-music-pack-1 (WAV)

## starting-over

- Title: "Starting Over"
- Author: Tricks & Traps
- Licence: CC0-1.0
- Source: https://opengameart.org/content/free-rhythm-game-music-pack-1 (WAV)
