# Public identity: original game, native format only

dj-rro is published on GitHub as an original turntable mixing game, open source. The public repo reads only the native Mix format (ADR 0006): its content comes from the Mixes shipped with the game (ADR 0019) and from the Songs the player imports (ADR 0016). MIDI import and Song import are kept.

The public repo is a **new repo**, created from a clean snapshot on the day of v1: its first commit contains only what can be published. Public commits use GitHub's masked address (noreply).

The crates carry the `rro-` prefix: `rro-core`, `rro-adapters`, `rro-judge`, `rro-import`, `rro-web`, `rro-page` and `rro-cli`.

The README and `CONTRIBUTING.md` are in English.

**Rejected alternatives:**
- **Publishing the working repo, with or without rewriting history**: rewriting hundreds of commits is risky, and anything missed would stay public.
- **Creating the public repo right away and doing the port there**: the working workflow (local runner, automerge) serves until v1, and the public repo is clean from its first commit.

Consequences:
- The engine has its own description (`docs/engine.md`), written from the code and the tests.
- This ADR is not legal advice.

Source: grill of the web port and publication (2026-12-07).

**Amendment of 2026-12-11 (M20 grill)**:
- **Language**: all documentation moves to English, including the engine description (`docs/engine.md`), the ADRs, `CONTEXT.md` and `CLAUDE.md`. Commit messages are in English from the public repo onwards. Identifiers, file names, comments and tests stay in French for now, and `CONTEXT.md` gives, for each term, the French identifier used in the code.
- **What the public repo keeps**: the ADRs, but no PRD.
- **Name**: the public repo is `rro-toulouse/dj-rro`. The licences are in the name of "the dj-rro contributors", and commits are signed `rro-toulouse` with the noreply address.
- **Storage**: no Git LFS. `art/` and the golden files are in Git.
