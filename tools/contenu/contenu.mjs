// Le dossier `content/` et son manifeste (PRD M17 ; ADR 0019 amendé), lus par les outils du contenu.
//
//   content/manifeste.json   { "format": 1, "mixes": [ { slug, empreinte, titre, artiste, licence,
//                               charts: [{ difficulte, empreinteChart }], audio: [...], taille, duree } ] }
//   content/<slug>/          mix.json et Charts (chart_<difficulte>.json) de chaque Mix livré
//
// Le format du manifeste est celui que lit le jeu (web/src/distribution/manifeste.ts).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { calculerEmpreintes, DIFFICULTES, fichierDuChart } from "./empreintes.mjs";
import { dureeDuStem } from "./duree.mjs";

export const FORMAT_MANIFESTE = 1;

/** Le manifeste de `content` : `{ format, mixes }`. */
export function lireManifeste(content) {
  const manifeste = JSON.parse(readFileSync(join(content, "manifeste.json"), "utf8"));
  if (manifeste?.format !== FORMAT_MANIFESTE || !Array.isArray(manifeste.mixes)) {
    throw new Error(`${join(content, "manifeste.json")} : format inconnu.`);
  }
  return manifeste;
}

/** Les slugs des Mix livrés de `content` : les dossiers qui ont un mix.json, triés. */
export function slugs(content) {
  return readdirSync(content, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(content, d.name, "mix.json")))
    .map((d) => d.name)
    .sort();
}

/** Le Mix livré `slug` de `content` : son mix.json et ses Charts (chemin → octets). */
export function lireMix(content, slug) {
  const dossier = join(content, slug);
  const meta = JSON.parse(readFileSync(join(dossier, "mix.json"), "utf8"));
  const charts = new Map();
  for (const difficulte of DIFFICULTES) {
    const chemin = join(dossier, fichierDuChart(difficulte));
    if (existsSync(chemin)) charts.set(fichierDuChart(difficulte), readFileSync(chemin));
  }
  return { meta, charts };
}

/** L'entrée de manifeste du Mix `slug`, de métadonnées `meta`, de Charts et d'audio donnés. */
export function entreeDuManifeste(slug, meta, charts, audio) {
  const { empreinte, charts: parDifficulte } = calculerEmpreintes(new Map([...charts, ...audio]));
  const { spdx, auteur, source } = meta.licence ?? {};
  return {
    slug,
    empreinte,
    titre: meta.title ?? "",
    artiste: meta.artist ?? "",
    licence: { spdx, auteur, source },
    charts: Object.entries(parDifficulte).map(([difficulte, empreinteChart]) => ({ difficulte, empreinteChart })),
    audio: [...audio.keys()],
    taille: [...audio.values()].reduce((n, o) => n + o.length, 0),
    duree: dureeDuStem(audio.get("red.opus") ?? audio.get("red.flac") ?? Buffer.alloc(0)),
  };
}

/**
 * Ce qui distingue l'entrée `attendue` (recalculée) de celle du manifeste, `publiee` : une liste
 * de phrases, vide si elles concordent. L'ordre de `audio` ne compte pas.
 */
export function ecarts(publiee, attendue) {
  const e = [];
  if (publiee.empreinte !== attendue.empreinte) {
    e.push(`Empreinte ${attendue.empreinte} au lieu de ${publiee.empreinte} (un Chart ou l'audio a changé : relancer tools/publish-content)`);
  }
  for (const champ of ["titre", "artiste", "taille", "duree"]) {
    if (publiee[champ] !== attendue[champ]) e.push(`${champ} ${JSON.stringify(attendue[champ])} au lieu de ${JSON.stringify(publiee[champ])}`);
  }
  for (const champ of ["licence", "charts"]) {
    if (JSON.stringify(publiee[champ]) !== JSON.stringify(attendue[champ])) e.push(`${champ} différent(e)s du manifeste`);
  }
  if (JSON.stringify([...(publiee.audio ?? [])].sort()) !== JSON.stringify([...attendue.audio].sort())) {
    e.push("fichiers audio différents du manifeste");
  }
  return e;
}

/** Les écarts entre la liste des Mix de `content/` et celle du manifeste. */
export function ecartsDeListe(content, manifeste) {
  const dossiers = slugs(content);
  const publies = manifeste.mixes.map((m) => m.slug);
  return [
    ...dossiers.filter((s) => !publies.includes(s)).map((s) => `${s} : dans content/ mais pas dans le manifeste (relancer tools/publish-content)`),
    ...publies.filter((s) => !dossiers.includes(s)).map((s) => `${s} : dans le manifeste mais pas dans content/`),
  ];
}
