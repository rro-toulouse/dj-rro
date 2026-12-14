#!/bin/bash

INPUT=$(cat)
# Pas de dépendance à jq (absent sur cette machine) : on teste le JSON brut.
COMMAND="$INPUT"

DANGEROUS_PATTERNS=(
  # Push forcé, sous toutes ses formes.
  "push --force"
  "push -f"
  "--force-with-lease"
  "git push[^\"]*[ :]\+"
  # Push sur main (origin main, HEAD:main, refs/heads/main).
  "git push[^\"]*[ :/]main([ \"]|$)"
  # Push qui supprime ou écrase des refs distantes.
  "git push[^\"]*--delete"
  "git push[^\"]*--mirror"
  "git push[^\"]* :[^ \"]"
  # Commandes destructrices en local.
  "git reset --hard"
  "reset --hard"
  "git clean -fd"
  "git clean -f"
  "git branch -D"
  "git checkout \."
  "git restore \."
)

for pattern in "${DANGEROUS_PATTERNS[@]}"; do
  if echo "$COMMAND" | grep -qE -- "$pattern"; then
    echo "BLOCKED: '$COMMAND' matches dangerous pattern '$pattern'. The user has prevented you from doing this." >&2
    exit 2
  fi
done

exit 0