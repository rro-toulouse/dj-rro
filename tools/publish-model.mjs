#!/usr/bin/env node
// Publie le modèle de Séparation (#14, docs/import/separation.md) sur le bucket du contenu.
//
//   node tools/publish-model.mjs --dossier <dossier> [--envoyer]
//
// `<dossier>` contient les fichiers de web/src/separation/modele.json : les huit .onnx (fp16 et fp32) et le
// WASM d'onnxruntime-web. Chacun est vérifié par sa taille et son SHA-256. Sans `--envoyer`, le script
// n'écrit rien ; avec, il les pousse par wrangler sous `modeles/<sha256>/<nom>`, comme publish-content.
// Étape manuelle, jamais lancée par la CI.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BUCKET = "dj-rro-content";
const WRANGLER = "wrangler@4.171.1";

const args = process.argv.slice(2);
const dossier = args[args.indexOf("--dossier") + 1];
if (!args.includes("--dossier") || !dossier) {
  console.error("usage : node tools/publish-model.mjs --dossier <dossier> [--envoyer]");
  process.exit(2);
}

const { fichiers } = JSON.parse(readFileSync(join(REPO, "web/src/separation/modele.json"), "utf8"));
// Tous vérifiés avant le premier envoi.
for (const { nom, taille, sha256 } of fichiers) {
  const octets = readFileSync(join(dossier, nom));
  if (octets.length !== taille || createHash("sha256").update(octets).digest("hex") !== sha256) {
    console.error(`${nom} ne correspond pas à modele.json`);
    process.exit(1);
  }
}

for (const { nom, sha256 } of fichiers) {
  const cle = `modeles/${sha256}/${nom}`;
  console.log(`${args.includes("--envoyer") ? "envoi" : "à envoyer"} : ${cle}`);
  if (!args.includes("--envoyer")) continue;
  const type = nom.endsWith(".wasm") ? "application/wasm" : "application/octet-stream";
  const commande = ["--yes", WRANGLER, "r2", "object", "put", `${BUCKET}/${cle}`, "--file", join(dossier, nom), "--content-type", type, "--cache-control", "public, max-age=31536000, immutable", "--remote"];
  const windows = process.platform === "win32";
  const r = spawnSync(windows ? "npx.cmd" : "npx", windows ? commande.map((a) => `"${a}"`) : commande, { stdio: "inherit", shell: windows });
  if (r.status !== 0) {
    console.error(`wrangler a échoué sur ${cle} (code ${r.status}).`);
    process.exit(1);
  }
}
