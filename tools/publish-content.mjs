#!/usr/bin/env node
// Publie l'audio des Mix livrés et régénère le manifeste (PRD M17, ticket 4 ; ADR 0019 amendé ;
// docs/content/production.md).
//
//   node tools/publish-content.mjs --audio <dossier> [--content <dossier>] [--envoyer]
//
// `<audio>/<slug>/` contient l'audio encodé de chaque Mix livré `content/<slug>/`, hors du repo :
// green.opus, blue.opus, red.opus et samples/NN.wav. Pour chaque Mix, le script calcule l'Empreinte
// et les Empreintes de Chart (Stems Opus, Charts de `content/<slug>/`, samples), comme le jeu.
//
// Sans `--envoyer`, il n'écrit rien : il affiche le manifeste et ce qu'il pousserait. Avec
// `--envoyer`, il pousse sur le bucket R2 `dj-rro-content` (https://content.dj-rro.party/) chaque
// fichier sous `<empreinte>/<chemin>`, avec `Cache-Control: public, max-age=31536000, immutable`,
// sauf ceux que le bucket sert déjà (ce qu'une Empreinte nomme ne change jamais), puis il réécrit
// `content/manifeste.json`. L'envoi passe par wrangler, avec le jeton R2 du poste
// (`CLOUDFLARE_API_TOKEN`, permission Workers R2 Storage Edit) : c'est une étape manuelle, jamais
// lancée par la CI.
//
// Node 22, sans dépendance (wrangler est lancé par npx).

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { entreeDuManifeste, FORMAT_MANIFESTE, lireMix, slugs } from "./contenu/contenu.mjs";
import { cheminsCouverts, SAMPLE } from "./contenu/empreintes.mjs";
import { BASE, options } from "./fetch-content.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const BUCKET = "dj-rro-content";
export const CACHE_CONTROL = "public, max-age=31536000, immutable";
const WRANGLER = "wrangler@4.171.1";
const STEMS_OPUS = ["green.opus", "blue.opus", "red.opus"];

/** Le type MIME d'un fichier audio, celui du Caddyfile pour l'Opus. */
const typeDe = (chemin) => (chemin.endsWith(".opus") ? "audio/ogg; codecs=opus" : "audio/wav");

/** L'audio encodé du Mix `slug` : Map chemin → octets. Lève une erreur s'il est hors du format. */
function lireAudio(audio, slug) {
  const dossier = join(audio, slug);
  if (!existsSync(dossier) || !statSync(dossier).isDirectory()) {
    throw new Error(`${slug} : ${dossier} introuvable (l'audio encodé du Mix).`);
  }
  const chemins = readdirSync(dossier, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => relative(dossier, join(f.parentPath, f.name)).split(sep).join("/"));
  const erreurs = [
    ...STEMS_OPUS.filter((s) => !chemins.includes(s)).map((s) => `${s} manquant`),
    ...chemins.filter((c) => !STEMS_OPUS.includes(c) && !SAMPLE.test(c)).map((c) => `${c} hors du format (Stems en Opus, samples/NN.wav)`),
  ];
  if (erreurs.length > 0) throw new Error(`${slug} : ${erreurs.join(" ; ")}.`);
  return new Map(cheminsCouverts(chemins).map((c) => [c, readFileSync(join(dossier, c))]));
}

/**
 * Calcule le manifeste des Mix livrés de `content` avec l'audio de `audio`. Si `envoyer` est donné,
 * pousse chaque fichier que `existe` ne trouve pas, puis écrit le manifeste. Renvoie le manifeste et
 * les clés à pousser (ou poussées).
 *
 * - `envoyer(cle, fichier, type)` : pousse le fichier local `fichier` sous la clé `cle` du bucket ;
 * - `existe(cle, taille)` : vrai si le bucket sert déjà `cle`, avec cette taille.
 */
export async function publierContenu({ content = join(REPO, "content"), audio, envoyer, existe = async () => false }) {
  const mixes = slugs(content).map((slug) => {
    const { meta, charts } = lireMix(content, slug);
    return { entree: entreeDuManifeste(slug, meta, charts, lireAudio(audio, slug)) };
  });
  const manifeste = { format: FORMAT_MANIFESTE, mixes: mixes.map((m) => m.entree) };
  const aPousser = [];
  for (const { slug, empreinte, audio: chemins } of manifeste.mixes) {
    for (const chemin of chemins) {
      const fichier = join(audio, slug, chemin);
      const cle = `${empreinte}/${chemin}`;
      if (!(await existe(cle, statSync(fichier).size))) aPousser.push({ cle, fichier, type: typeDe(chemin) });
    }
  }
  if (envoyer) {
    for (const { cle, fichier, type } of aPousser) await envoyer(cle, fichier, type);
    writeFileSync(join(content, "manifeste.json"), `${JSON.stringify(manifeste, null, 2)}\n`);
  }
  return { manifeste, aPousser };
}

/** Vrai si l'origine publique du contenu sert déjà `cle`, avec `taille` octets. Une origine
 * injoignable ne sert rien : le fichier sera poussé, ce qui est sans risque. */
async function existeSurR2(cle, taille) {
  try {
    const r = await fetch(`${BASE}${cle}`, { method: "HEAD" });
    return r.ok && Number(r.headers.get("content-length")) === taille;
  } catch {
    return false;
  }
}

/** Pousse `fichier` sous `cle` dans le bucket, par wrangler. */
function envoyerSurR2(cle, fichier, type) {
  const args = ["--yes", WRANGLER, "r2", "object", "put", `${BUCKET}/${cle}`, "--file", fichier, "--content-type", type, "--cache-control", CACHE_CONTROL, "--remote"];
  // npx est un .cmd sous Windows : il faut un shell, donc des arguments entre guillemets.
  const windows = process.platform === "win32";
  const r = spawnSync(windows ? "npx.cmd" : "npx", windows ? args.map((a) => `"${a}"`) : args, { stdio: "inherit", shell: windows });
  if (r.status !== 0) throw new Error(`wrangler a échoué sur ${cle} (code ${r.status}).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const argv = process.argv.slice(2);
    const envoi = argv.includes("--envoyer");
    const o = options(argv.filter((a) => a !== "--envoyer"));
    if (!o.audio) throw new Error("Usage : node tools/publish-content.mjs --audio <dossier> [--content <dossier>] [--envoyer]");
    const { manifeste, aPousser } = await publierContenu({
      content: o.content && resolve(o.content),
      audio: resolve(o.audio),
      existe: existeSurR2,
      envoyer: envoi ? envoyerSurR2 : undefined,
    });
    for (const m of manifeste.mixes) console.log(`${m.slug} : ${m.empreinte} (${(m.taille / 1e6).toFixed(1)} Mo)`);
    for (const { cle } of aPousser) console.log(`${envoi ? "poussé" : "à pousser"} : ${cle}`);
    console.log(envoi ? "content/manifeste.json régénéré." : "Simulation : rien n'est poussé ni écrit. Relancer avec --envoyer pour publier.");
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
