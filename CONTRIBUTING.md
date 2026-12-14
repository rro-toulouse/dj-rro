# Contributing to dj-rro

Thanks for your interest. Issues and pull requests are open to everyone. By taking part, you agree to follow the [code of conduct](CODE_OF_CONDUCT.md).

## Before you start

- Read [docs/engine.md](docs/engine.md) (what the engine does) and [CONTEXT.md](CONTEXT.md) (the domain language). Use the terms of `CONTEXT.md` in code, tests, issues and commits.
- The architecture decisions are in [docs/adr/](docs/adr/). A change that goes against one of them needs a new ADR, discussed in an issue first.
- For anything larger than a small fix, open an issue (or comment on an existing one) before writing code, so that the change can be split into tickets.
- To set up the project, follow [Build from source](README.md#build-from-source) in the README.

## Rules

### Test first

- TDD: write a failing test before any production code, then make it pass, then refactor.
- Every audio behaviour has a **measurable oracle**: a golden WAV, a property (monotonic Crossfader gain, no discontinuity between buffers…) or a real-time test (no allocation in the audio callback). See [§ 3.1 of docs/WORKFLOW.md](docs/WORKFLOW.md#31-test-oracles-the-agent-cannot-hear).
- What cannot be measured (the feel of the Scratch, a physical turntable, perceived latency) is labelled `manuel`, and the PR says how it was checked by hand.
- Never change a reference WAV to make a test pass without saying so, and why, in the PR.

### Architecture

- `rro-core` depends on no adapter, no audio API and no hardware, and makes no network call. Ports are traits in `rro-core`; their implementations live in `rro-adapters`.
- The audio thread never allocates, never takes a lock and never blocks. This also applies to the JavaScript of the AudioWorklet's `process()` in `web/src/temps-reel/` (an ESLint rule checks it).
- The web front end talks to Rust only through the two WASM facades, `rro-web` and `rro-page`.
- No new crate or npm dependency without a justification in the PR.
- No tracked file over 5 MB. The audio of the Shipped Mixes lives outside the repo.

### Language

- Documentation, issues, pull requests and commit messages are in **English**.
- The code is still in **French**: identifiers, file names, comments and tests. Write new code in French too, using the French identifier that `CONTEXT.md` gives for each term.

### Pull requests

- **One PR per ticket**, small and focused.
- Commit message: `<crate or area>: <change>`, in English, for example `rro-judge: count missed Spikes` or `web: show the calibration result`.
- Before opening the PR, run the checks:

  ```sh
  cargo fmt --all && cargo clippy --workspace -- -D warnings
  cargo nextest run --workspace
  ```

  and, in `web/`, `npm run lint`, `npm run typecheck` and `npm test` (plus `npm run e2e` if you touched the game or the AudioWorklet).
- Link the issue in the description (`Closes #<number>`) and point out any gap with it.
- The CI must be green: it runs on GitHub's hosted Linux runners (see [docs/WORKFLOW.md](docs/WORKFLOW.md)). Tests that need a turntable stay manual.
- Every PR, including those written with an agent, is read and merged by hand by a maintainer. There is no auto-merge.

### Coding with an agent

[CLAUDE.md](CLAUDE.md) holds the project rules for coding agents; they are the same as above. You remain responsible for what you submit: read the diff before opening the PR.

## Licence

There is no CLA. By submitting a contribution, you agree that it is published under the project's licence, `MIT OR Apache-2.0`, at the user's option (see [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE)). Content for a Shipped Mix follows the rules of [content/LICENSE](content/LICENSE) and [content/CREDITS.md](content/CREDITS.md).

## Security

Do not report a vulnerability in a public issue: see [SECURITY.md](SECURITY.md).
