// Le chargement des catalogues (PRD M18) : un JSON par écran et par langue, <langue>/<écran>.json,
// découverts par `import.meta.glob` (un écran de plus n'édite aucune liste). Ils sont dans le bundle,
// chacun derrière un import dynamique : le chargement à la demande viendra sans toucher aux écrans.

import type { Langue } from "./langues";

const FICHIERS = import.meta.glob<Record<string, unknown>>("./*/*.json", { import: "default" });

/** Les textes de `langue`, par clé préfixée par l'écran (`bibliotheque.vide`). */
export async function chargerCatalogues(langue: Langue): Promise<Map<string, unknown>> {
  const textes = new Map<string, unknown>();
  const charges = await Promise.all(
    Object.entries(FICHIERS)
      .filter(([chemin]) => chemin.startsWith(`./${langue}/`))
      .map(async ([chemin, charger]) => [chemin.slice(langue.length + 3, -".json".length), await charger()] as const),
  );
  for (const [ecran, catalogue] of charges) {
    for (const [cle, texte] of Object.entries(catalogue)) {
      textes.set(`${ecran}.${cle}`, texte);
    }
  }
  return textes;
}
