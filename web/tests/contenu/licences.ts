// La vérification des licences de `content/` (PRD M17, CA-2) : chaque Mix livré, `content/<slug>/`, a
// dans son mix.json une licence acceptée, et une entrée `## <slug>` dans `content/CREDITS.md` qui
// reprend son titre, son auteur, sa licence et sa source.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { licenceAcceptee, lireLicence } from "../../src/bibliotheque/licence";

/** Les entrées de CREDITS.md, par slug : le texte sous chaque titre `## <slug>`, hors des blocs de code. */
export function entreesCredits(credits: string): Map<string, string> {
  const entrees = new Map<string, string>();
  let slug: string | null = null;
  let code = false;
  for (const ligne of credits.split(/\r?\n/)) {
    if (ligne.startsWith("```")) {
      code = !code;
    }
    const titre = code ? null : /^## +(\S+)\s*$/.exec(ligne);
    if (titre) {
      slug = titre[1];
      entrees.set(slug, "");
    } else if (!code && /^#{1,2} /.test(ligne)) {
      slug = null;
    } else if (slug !== null) {
      entrees.set(slug, `${entrees.get(slug)}${ligne}\n`);
    }
  }
  return entrees;
}

/** Les Mix livrés de `racine` : les dossiers qui ont un mix.json. */
export function mixLivres(racine: string): string[] {
  return readdirSync(racine, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(racine, d.name, "mix.json")))
    .map((d) => d.name)
    .sort();
}

/** Ce qui manque aux Mix livrés de `racine` (le dossier `content/`) ; vide si tout y est. */
export function verifierLicences(racine: string): string[] {
  const erreurs: string[] = [];
  const chemin = join(racine, "CREDITS.md");
  const credits = existsSync(chemin) ? entreesCredits(readFileSync(chemin, "utf8")) : null;
  if (!credits) {
    erreurs.push("CREDITS.md manque");
  }
  for (const slug of mixLivres(racine)) {
    const meta = JSON.parse(readFileSync(join(racine, slug, "mix.json"), "utf8")) as { title?: unknown };
    const licence = lireLicence(meta);
    if (!licence) {
      erreurs.push(`${slug}/mix.json : licence manquante ou mal formée ({spdx, auteur, source})`);
      continue;
    }
    if (!licenceAcceptee(licence)) {
      erreurs.push(`${slug}/mix.json : licence ${licence.spdx} refusée (ni NC ni ND)`);
    }
    const entree = credits?.get(slug);
    if (credits && entree === undefined) {
      erreurs.push(`${slug} : pas d'entrée « ## ${slug} » dans CREDITS.md`);
    }
    if (entree !== undefined) {
      const titre = typeof meta.title === "string" ? meta.title : "";
      for (const [quoi, valeur] of [["titre", titre], ["auteur", licence.auteur], ["licence", licence.spdx], ["source", licence.source]]) {
        if (valeur && !entree.includes(valeur)) {
          erreurs.push(`${slug} : l'entrée de CREDITS.md ne cite pas ${quoi} « ${valeur} »`);
        }
      }
    }
  }
  return erreurs;
}
