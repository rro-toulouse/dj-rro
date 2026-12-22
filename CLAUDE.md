# CLAUDE.md — dj-rro

## Context
Mix engine for a DJ game. Engine: `docs/engine.md`. Vocabulary: `CONTEXT.md`. Decisions: `docs/adr/`.
Read `docs/engine.md` and `CONTEXT.md` before any non-trivial task. Use the terms of `CONTEXT.md` in code, tests and commits.

## Languages
- Documentation and commit messages are in English.
- Code is still in French for now: identifiers, file names, comments and tests. Write new code in French too, using the French identifiers that `CONTEXT.md` gives for each term.

## Architecture (not negotiable without an ADR)
- `engine/` = the engine, the Judge and the import, in Rust. `rro-core` depends on no adapter, no audio API and no hardware.
- `web/` = the game (Vite, TypeScript, Three.js, Svelte): a thin layer on top of the engine and the Judge in WASM (ADR 0013 to 0015).
- Ports are traits in `rro-core`; their implementations live in `rro-adapters`.
- The web front end talks to Rust only through two WASM facades: `rro-web` (the engine, in the AudioWorklet) and `rro-page` (the Judge and the Timeline, on the main thread; Chart generation, in a Web Worker). C API (`extern "C"`), pointers into linear memory, no strings, no `wasm-bindgen`.
- `rro-cli` and the native adapters (cpal, hidapi, midir) stay as a test bench, outside the game.
- Audio thread: no allocation, no lock, no blocking call. Communication through lock-free queues only.
- The audio thread rule also applies to the JS of the AudioWorklet's `process()`: in `web/src/temps-reel/`, nothing allocates outside constructors and static methods (ESLint rule in `web/eslint.config.js`). Queue format: `docs/web/files-moteur.md`.

## Way of working
- TDD: a failing test before any production code (`/tdd`).
- Every audio behaviour has a measurable oracle (golden WAV, property, real-time test). If it cannot be measured, label the ticket `manuel` and say so.
- Never change a reference WAV to make a test pass without saying so explicitly in the PR.
- Small PRs, one per ticket. Commit message: `<crate>: <change>`, in English.
- Ticket done (fmt, clippy and tests green): commit, `git push -u origin <branch>` and open a PR with `gh`, without asking. Never push to `main`, never force-push, never merge a PR yourself.

## Commands
- Tests: `cargo nextest run --workspace`
- Lint: `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings`
- Web front end (in `web/`):
  - `npm run dev`: the game (`/`, settings in the URL: `web/src/jeu/reglages.ts`) and the engine test bench (`/banc.html`) on the Vite server (COOP/COEP, route `/golden/` to `engine/tests/golden/`);
  - `npm run build:wasm`: builds `rro_web.wasm` and copies it into `web/public/`;
  - `npm test` (builds `rro_web.wasm`, then Vitest), `npm run lint`, `npm run typecheck`;
  - `npm run build`, then `npm run preview`: the static build, without the golden route;
  - `npm run e2e`: Playwright, the game page and the 11 golden files rendered by the AudioWorklet in headless Chrome (Chromium installed by `npx playwright install chromium`).
- Game container: `docker compose up --build` serves `http://localhost:8080`; its tests (in `web/`): `npx playwright test -c playwright.distribution.config.ts` (`RRO_URL` for another address).
- Shipped content (`docs/content/production.md`): `node tools/fetch-content.mjs` checks the manifest and the audio on R2 (CI job `contenu`); `node tools/publish-content.mjs --audio <folder>` simulates a publication, `--envoyer` pushes to R2 (never without the user's approval).
- Test bench: `cargo run -p rro-cli -- play <mix>`
- Art assets: `tools/build-art.ps1` (all) or `tools/build-art.ps1 <asset>` (Blender 5.3).

## Forbidden
- No network call from `rro-core`.
- No new crate dependency without justifying it in the PR.

## Blender
- One `.blend` per asset in `art/`, scripted glTF export (`tools/blender/`) to `web/public/art/`, 1 unit = 1 m, naming `SM_` / `M_` / `T_`. The `.blend` and `.glb` files are committed without LFS, like the whole repo (CI guard: no tracked file over 5 MB), and the `.blend` files only have relative paths; materials are rebuilt in Three.js from the theme (ADR 0011, ADR 0013).
- Use the Blender MCP to inspect or touch up an asset; the script in `tools/blender/assets/` stays the source.
