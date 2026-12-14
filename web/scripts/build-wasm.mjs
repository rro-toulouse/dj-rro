// `npm run build:wasm` : construit les deux binaires WASM (sans wasm-pack) et les copie dans
// public/, d'où Vite les sert et les met dans le build. rro_web.wasm est le moteur, dans
// l'AudioWorklet ; rro_page.wasm est le Judge et la Timeline, sur le thread principal (ADR 0014
// amendé). Sans chemin propre à un système, pour la CI sous Linux.

import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const BINAIRES = ["rro-web", "rro-page"];

const racine = fileURLToPath(new URL("../..", import.meta.url));
execFileSync(
  "cargo",
  ["build", ...BINAIRES.flatMap((b) => ["-p", b]), "--release", "--target", "wasm32-unknown-unknown", "--locked"],
  { cwd: racine, stdio: "inherit" },
);
const publique = new URL("../public/", import.meta.url);
mkdirSync(publique, { recursive: true });
for (const binaire of BINAIRES) {
  const fichier = `${binaire.replace("-", "_")}.wasm`;
  copyFileSync(new URL(`../../target/wasm32-unknown-unknown/release/${fichier}`, import.meta.url), new URL(fichier, publique));
}
