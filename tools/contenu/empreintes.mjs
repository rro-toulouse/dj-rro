// Les Empreintes d'un Mix, calculées en Node pour les outils du contenu (PRD M17, ticket 4) : le
// même calcul que le jeu (web/src/bibliotheque/empreintes.ts, ADR 0017 amendé), vérifié sur des
// golden par web/tests/contenu/outils.test.ts. SHA-256 des fichiers couverts, dans l'ordre (Stems
// green, blue, red, Charts par Difficulté, samples), chacun précédé de `<chemin>\0<taille>\0`.
//
// - Empreinte du Mix : Stems, Charts et samples.
// - Empreinte de Chart, une par Difficulté : les trois Stems et ce Chart.

import { createHash } from "node:crypto";

/** Les noms des Stems, dans l'ordre de la table du jeu (web/src/moteur/stems.ts) : Lane, puis codec. */
export const STEMS = ["green", "blue", "red"].flatMap((lane) => ["flac", "opus"].map((codec) => `${lane}.${codec}`));
/** Les Difficultés, dans l'ordre du jeu (web/src/moteur/chargement.ts). */
export const DIFFICULTES = ["beginner", "easy", "medium", "hard", "expert"];
/** Un sample freestyle. */
export const SAMPLE = /^samples\/\d{2}\.wav$/;

export const fichierDuChart = (difficulte) => `chart_${difficulte}.json`;

/** Les chemins de `chemins` que l'Empreinte du Mix couvre, dans leur ordre. */
export function cheminsCouverts(chemins) {
  const presents = new Set(chemins);
  return [
    ...STEMS.filter((s) => presents.has(s)),
    ...DIFFICULTES.map(fichierDuChart).filter((c) => presents.has(c)),
    ...[...presents].filter((c) => SAMPLE.test(c)).sort(),
  ];
}

function sha256(chemins, fichiers) {
  const h = createHash("sha256");
  for (const chemin of chemins) {
    const octets = fichiers.get(chemin);
    h.update(`${chemin}\0${octets.length}\0`);
    h.update(octets);
  }
  return h.digest("hex");
}

/**
 * Les Empreintes du Mix dont `fichiers` (Map chemin relatif → octets) donne les fichiers :
 * `{ empreinte, charts: { <difficulte>: <empreinte de Chart> } }`, les Difficultés dans l'ordre.
 */
export function calculerEmpreintes(fichiers) {
  const chemins = cheminsCouverts(fichiers.keys());
  const stems = STEMS.filter((s) => fichiers.has(s));
  const charts = {};
  for (const difficulte of DIFFICULTES) {
    const chart = fichierDuChart(difficulte);
    if (fichiers.has(chart)) {
      charts[difficulte] = sha256([...stems, chart], fichiers);
    }
  }
  return { empreinte: sha256(chemins, fichiers), charts };
}
