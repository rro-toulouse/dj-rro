#!/usr/bin/env node
// Récupère l'audio des Mix livrés et vérifie leur Empreinte (PRD M17, ticket 4 ; ADR 0019 amendé).
//
//   node tools/fetch-content.mjs [--content <dossier>] [--base <url>] [--sortie <dossier>]
//
// Pour chaque Mix de `<content>/manifeste.json` (par défaut le `content/` du repo), télécharge son
// audio depuis `<base><empreinte>/<chemin>` (par défaut https://content.dj-rro.party/), recalcule
// l'Empreinte et les Empreintes de Chart avec les Charts de `<content>/<slug>/`, et range l'audio
// sous `<sortie>/<empreinte>/` (par défaut target/contenu/). Un écart, un Mix de `content/` absent du
// manifeste ou un fichier introuvable fait échouer le script (code 1) : rien n'est rangé.
//
// L'audio déjà présent sous `<sortie>/<empreinte>/` n'est pas retéléchargé, mais il est vérifié :
// ce qu'une Empreinte nomme ne change jamais.
//
// Usages : l'étape `contenu` du Dockerfile (`--sortie /content`), et le garde-fou de la CI (CA-9) :
// retoucher un Chart change l'Empreinte, et la vérification échoue tant que
// tools/publish-content.mjs n'a pas republié.
//
// Node 22, sans dépendance.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ecarts, ecartsDeListe, entreeDuManifeste, lireManifeste, lireMix } from "./contenu/contenu.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const BASE = "https://content.dj-rro.party/";

/** Télécharge `url` ; lève une erreur lisible si elle ne répond pas 200. */
async function telecharger(f, url) {
  const r = await f(url);
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/**
 * Récupère et vérifie l'audio de chaque Mix livré de `content`. Renvoie, par Mix, le nombre de
 * fichiers téléchargés. Lève une `Error` qui liste les écarts.
 */
export async function recupererContenu({ content = join(REPO, "content"), base = BASE, sortie = join(REPO, "target", "contenu"), fetch: f = (url) => fetch(url) } = {}) {
  const manifeste = lireManifeste(content);
  const erreurs = ecartsDeListe(content, manifeste);
  if (erreurs.length > 0) throw new Error(erreurs.join("\n"));
  const base_ = base.endsWith("/") ? base : `${base}/`;
  const bilan = [];
  for (const publiee of manifeste.mixes) {
    const { slug, empreinte } = publiee;
    const { meta, charts } = lireMix(content, slug);
    const dossier = join(sortie, empreinte);
    const audio = new Map();
    let telecharges = 0;
    for (const chemin of publiee.audio) {
      const local = join(dossier, chemin);
      if (existsSync(local)) {
        audio.set(chemin, readFileSync(local));
      } else {
        audio.set(chemin, await telecharger(f, `${base_}${empreinte}/${chemin}`));
        telecharges += 1;
      }
    }
    const e = ecarts(publiee, entreeDuManifeste(slug, meta, charts, audio));
    if (e.length > 0) {
      // Un cache qui ne vérifie plus est faux : il ne doit pas servir au prochain lancement.
      rmSync(dossier, { recursive: true, force: true });
      throw new Error(`${slug} (${empreinte}) refusé :\n- ${e.join("\n- ")}`);
    }
    if (telecharges > 0) {
      const partiel = join(sortie, `.partiel-${empreinte}`);
      rmSync(partiel, { recursive: true, force: true });
      for (const [chemin, octets] of audio) {
        mkdirSync(dirname(join(partiel, chemin)), { recursive: true });
        writeFileSync(join(partiel, chemin), octets);
      }
      rmSync(dossier, { recursive: true, force: true });
      mkdirSync(sortie, { recursive: true });
      renameSync(partiel, dossier);
    }
    bilan.push({ slug, empreinte, telecharges });
  }
  return bilan;
}

/** Les options `--nom valeur` de `argv`. */
export function options(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    const nom = argv[i];
    if (!nom.startsWith("--") || argv[i + 1] === undefined) throw new Error(`Option invalide : ${nom}`);
    o[nom.slice(2)] = argv[i + 1];
  }
  return o;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const o = options(process.argv.slice(2));
    const bilan = await recupererContenu({
      content: o.content && resolve(o.content),
      base: o.base,
      sortie: o.sortie && resolve(o.sortie),
    });
    for (const { slug, empreinte, telecharges } of bilan) {
      console.log(`${slug} : ${empreinte} vérifié (${telecharges} fichier(s) téléchargé(s))`);
    }
    console.log(`${bilan.length} Mix livré(s) vérifié(s).`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
