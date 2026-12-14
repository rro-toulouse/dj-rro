// Les langues de l'interface (PRD M18) : l'anglais fait référence, l'auteur maintient le français. Le
// réglage `langue` du joueur vaut « auto » par défaut : la langue du navigateur.

export const LANGUES = ["en", "fr"] as const;

export type Langue = (typeof LANGUES)[number];

/** Le réglage du joueur : une langue, ou « auto » pour suivre le navigateur. */
export type ReglageLangue = "auto" | Langue;

export const LANGUE_PAR_DEFAUT: ReglageLangue = "auto";

/** Le réglage gardé, relu : « auto » pour une valeur illisible ou une langue qu'on n'a plus. */
export function langueLue(brut: unknown): ReglageLangue {
  return brut === "auto" || LANGUES.includes(brut as Langue) ? (brut as ReglageLangue) : LANGUE_PAR_DEFAUT;
}

/** La langue affichée : celle du réglage, ou pour « auto » le premier préfixe connu de
 * `navigator.languages`, sinon l'anglais. */
export function langueResolue(reglage: ReglageLangue, navigateur: readonly string[]): Langue {
  if (reglage !== "auto") {
    return reglage;
  }
  for (const etiquette of navigateur) {
    const prefixe = etiquette.split("-")[0].toLowerCase();
    if (LANGUES.includes(prefixe as Langue)) {
      return prefixe as Langue;
    }
  }
  return "en";
}
