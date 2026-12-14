#!/bin/bash
# Setup des worktrees (SessionStart) : les worktrees des sessions sont créés sans le smudge de Git
# LFS, et leurs fichiers LFS restent des pointeurs (golden FLAC/WAV, sources .blend d'art/). Les
# tests qui les lisent échouent alors sur « format non reconnu ». Dans un worktree où il reste des
# pointeurs, ce hook lance `git lfs pull` ; les objets LFS vivent dans le `.git` commun, seul le
# premier worktree les télécharge. Il ne bloque jamais la session.

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
command -v git-lfs >/dev/null 2>&1 || exit 0
# Le dépôt principal a déjà ses fichiers : seuls les worktrees liés sont concernés.
[ "$(git rev-parse --git-dir 2>/dev/null)" != "$(git rev-parse --git-common-dir 2>/dev/null)" ] || exit 0
# `git lfs ls-files` marque d'un « - » les fichiers restés pointeurs.
git lfs ls-files 2>/dev/null | grep -q ' - ' || exit 0

if ! git lfs pull >&2; then
  echo "lfs-worktree : git lfs pull a échoué, des fichiers LFS restent des pointeurs." >&2
fi
exit 0
