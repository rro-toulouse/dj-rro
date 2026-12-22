// La version du jeu, calculée au build (vite.config.ts) et affichée dans les Réglages : le tag Git que
// les workflows donnent dans RRO_VERSION (l'image se construit sans `.git`), sinon `git describe`.

import { execFileSync } from "node:child_process";

/** Le tag du dépôt, suivi du nombre de commits et du commit s'il n'est pas exactement dessus. */
function decrireLeDepot(): string {
  return execFileSync("git", ["describe", "--tags", "--always"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

export function versionDuBuild(env: { RRO_VERSION?: string } = process.env, decrire: () => string = decrireLeDepot): string {
  const donnee = env.RRO_VERSION?.trim();
  if (donnee) return donnee;
  try {
    return decrire().trim() || "dev";
  } catch {
    return "dev";
  }
}
