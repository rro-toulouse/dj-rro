#!/usr/bin/env node
// Garde-fou du dépôt public (PRD M20, ticket 6) : sans Git LFS, un fichier suivi de plus de 5 Mo
// fait échouer la CI. La taille est celle du blob de l'index, pas celle de la copie de travail.
//
// Usage, depuis la racine du dépôt : node tools/check-file-size.mjs

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** 5 Mo, en octets. */
export const LIMITE = 5_000_000;

/** Les fichiers suivis par l'index du dépôt `racine` au-delà de `limite` octets. */
export function fichiersTropGros(racine = process.cwd(), limite = LIMITE) {
  const git = (args, input) => execFileSync("git", args, { cwd: racine, input, maxBuffer: 1 << 28 }).toString("utf8");
  // `<mode> <objet> <étape>\t<chemin>`, séparés par NUL. Les sous-modules (mode 160000) n'ont pas de blob ici.
  const entrees = git(["ls-files", "-s", "-z"])
    .split("\0")
    .filter((e) => e && !e.startsWith("160000"))
    .map((e) => {
      const tab = e.indexOf("\t");
      return { objet: e.slice(0, tab).split(" ")[1], chemin: e.slice(tab + 1) };
    });
  if (entrees.length === 0) return [];
  const tailles = git(["cat-file", "--batch-check=%(objectsize)"], entrees.map((e) => e.objet).join("\n") + "\n")
    .trim()
    .split("\n")
    .map(Number);
  return entrees.map((e, i) => ({ chemin: e.chemin, taille: tailles[i] })).filter((f) => f.taille > limite);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const trop = fichiersTropGros();
  for (const { chemin, taille } of trop) {
    console.error(`${chemin} : ${(taille / 1e6).toFixed(1)} Mo, au-delà de ${LIMITE / 1e6} Mo`);
  }
  if (trop.length > 0) process.exit(1);
  console.log(`Aucun fichier suivi au-delà de ${LIMITE / 1e6} Mo.`);
}
