# dj-rro

dj-rro is an original, open-source turntable mixing game that runs in the browser. Two Decks play the Stems of a Mix; you follow the Chart with the platter, three buttons, the Crossfader and an effects dial, and the Judge scores your Performance.

The engine and the Judge are written in Rust (`engine/`) and compiled to WebAssembly for the game (`web/`: Vite, TypeScript, Three.js and Svelte). The audio engine runs in an AudioWorklet; nothing is computed on a server.

## Play

### Online

Open <https://dj-rro.party> in a recent Chrome or Edge. The Shipped Mixes stream from `content.dj-rro.party`; Songs you import stay in your browser.

### Play locally

The only prerequisite is [Docker](https://docs.docker.com/get-docker/) with Docker Compose. Everything runs in your browser: the container only serves static files.

```sh
docker compose up --build
```

Then open <http://localhost:8080> in a recent Chrome or Edge. To use the published image instead of building it, run `docker compose pull && docker compose up`.

The game only works from the machine that runs the container. It needs a cross-origin isolated page (`SharedArrayBuffer`, for the audio engine) and WebHID (for the controllers), and browsers only allow both in a secure context: over plain HTTP, that means `localhost`. From another machine, `http://<ip>:8080` is not a secure context, so the port is published on `127.0.0.1` only. Serving the game to other machines would require HTTPS.

The distribution tests run against the container: `npx playwright test -c playwright.distribution.config.ts` in `web/` (`RRO_URL` sets another address).

## Turntables

The game is played with the keyboard, an Xbox 360 DJ turntable (Gamepad API), or a Wii or PS3 DJ turntable (WebHID, Chrome and Edge only). Connect and calibrate them from **Settings › Controls**: see [Playing with a turntable](docs/joueur/platines.md).

## Build from source

Prerequisites:

- Rust stable (`rust-toolchain.toml`, with the `wasm32-unknown-unknown` target) and `cargo-nextest`.
- Node, at the version in `web/.nvmrc`, and Playwright's Chromium for the end-to-end tests (`npx playwright install chromium`, in `web/`).
- A recent Chrome or Edge.
- Blender 5.3, only to rebuild the art assets (`tools/build-art.ps1`): the exported `.glb` files are committed.

```sh
cd web
npm ci
npm run build:wasm   # builds the WASM modules of the engine and the Judge into web/public/
npm run dev          # serves the game on Vite's dev server
```

The game is at the root of the server, the engine test bench at `/banc.html`.

| Action | Command |
|---|---|
| Rust tests | `cargo nextest run --workspace` |
| Rust lint | `cargo fmt --all && cargo clippy --workspace -- -D warnings` |
| Web tests (in `web/`) | `npm test` (Vitest), `npm run lint`, `npm run typecheck` |
| End to end (in `web/`) | `npm run e2e` (Playwright, headless Chrome) |
| Static build (in `web/`) | `npm run build`, then `npm run preview` |
| Native test bench | `cargo run -p rro-cli -- play <mix>` (cpal output, Wii turntable through hidapi, MIDI through midir) |
| Rebuild the art assets | `tools/build-art.ps1` (all) or `tools/build-art.ps1 <asset>` |

## Documentation

- [docs/engine.md](docs/engine.md): the engine and the Judge, as the code implements them.
- [CONTEXT.md](CONTEXT.md): the domain language, with the French identifiers used in the code.
- [docs/adr/](docs/adr/): the architecture decisions.
- [docs/WORKFLOW.md](docs/WORKFLOW.md): how the project is developed, CI included.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and the [code of conduct](CODE_OF_CONDUCT.md). To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Licences

- **Code and art** (everything outside `content/`, including `art/` and `web/public/art/`): `MIT OR Apache-2.0`, at your option, copyright the dj-rro contributors. See [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE).
- **Font**: Big Shoulders Display, under the SIL Open Font License 1.1 (npm package `@fontsource/big-shoulders-display`).
- **Shipped Mixes** (`content/`): each Mix carries its own licence (CC0, CC BY, CC BY-SA or a written permission from the author), listed in [content/CREDITS.md](content/CREDITS.md); its Charts follow the licence of its Song. See [content/LICENSE](content/LICENSE). Their audio is not in this repo: it is published separately, as Opus Stems.
