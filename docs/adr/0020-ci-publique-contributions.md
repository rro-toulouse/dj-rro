# CI on GitHub's runners, open contributions

**CI**:
- The public repo has no self-hosted runner: a PR from a fork could run code on the author's machine.
- The CI runs on Linux runners hosted by GitHub, free for a public repo. It runs `fmt`, `clippy`, `nextest`, the WASM build, Vitest, Playwright (headless Chrome) and the build of the container image.
- Tests that need a turntable stay manual, under the `manuel` label.
- The local runner keeps serving the private repo until publication (ADR 0012).

**Contributions**:
- Issues and PRs are open.
- `CONTRIBUTING.md`, in English, restates the current rules: TDD, measurable oracle, one PR per ticket, commit message format.
- No CLA: a contribution is published under the project's licence, `MIT OR Apache-2.0`.
- A `CODE_OF_CONDUCT.md` adopts the Contributor Covenant.
- Only maintainers set the `automerge` label, and an external PR always goes through a review.
- `CLAUDE.md` stays in the repo, updated for the web architecture, because it also serves contributors who code with an agent.

**Rejected alternative**: **keeping the local runner on the public repo**, to reuse the development machine and its turntables. The risk of running foreign code on that machine outweighs it.

Source: grill of the web port and publication (2026-12-07).

**Amendment of 2026-12-11 (M20 grill)**: the public repo has **neither an `automerge` label nor native auto-merge**. A ruleset protects `main`: PR required, CI required, no force push and no deletion, and no required review, because a sole maintainer cannot approve their own PRs. The maintainer merges each PR by hand after reading it, including those from agents. The `Auto-merge` workflow is not carried over. The public contacts are `contact@dj-rro.party` for the code of conduct and GitHub's private vulnerability reporting for security.
