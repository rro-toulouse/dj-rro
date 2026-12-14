// Le texte d'une clé dans une langue (PRD M18) : un paramètre s'écrit `{nom}`, un nombre en paramètre
// passe par `Intl.NumberFormat` de la langue, un pluriel est un objet par catégorie de
// `Intl.PluralRules`, choisie par le paramètre `n`. Une clé absente retombe sur l'anglais.

import type { Langue } from "./langues";

/** Ce qu'un catalogue associe à une clé : un texte, ou un pluriel par catégorie. */
export type Texte = string | Partial<Record<Intl.LDMLPluralRule, string>>;

export type Valeur = string | number;

/** Les catalogues chargés : ceux de la langue, et l'anglais pour le repli. */
export interface Textes {
  langue: Langue;
  textes: ReadonlyMap<string, unknown>;
  anglais: ReadonlyMap<string, unknown>;
}

const nombres = new Map<Langue, Intl.NumberFormat>();
const pluriels = new Map<Langue, Intl.PluralRules>();

function memo<T>(cache: Map<Langue, T>, langue: Langue, creer: () => T): T {
  let valeur = cache.get(langue);
  if (valeur === undefined) {
    valeur = creer();
    cache.set(langue, valeur);
  }
  return valeur;
}

/** Un nombre écrit dans la langue. */
export function nombre(langue: Langue, n: number): string {
  return memo(nombres, langue, () => new Intl.NumberFormat(langue)).format(n);
}

/** Le texte de `cle` dans la langue de `textes`, avec ses paramètres ; `avertir` signale une clé
 * absente. */
export function traduire(
  { langue, textes, anglais }: Textes,
  cle: string,
  params: Readonly<Record<string, Valeur>> = {},
  avertir: (message: string) => void = () => {},
): string {
  let texte = textes.get(cle);
  if (texte === undefined) {
    texte = anglais.get(cle);
    avertir(
      texte === undefined ? `i18n : clé inconnue « ${cle} »` : `i18n : « ${cle} » manque en ${langue}, repli sur l'anglais`,
    );
    if (texte === undefined) {
      return cle;
    }
  }
  if (typeof texte !== "string") {
    const formes = texte as Partial<Record<Intl.LDMLPluralRule, string>>;
    const n = Number(params.n);
    const categorie = memo(pluriels, langue, () => new Intl.PluralRules(langue)).select(n);
    texte = formes[categorie] ?? formes.other ?? cle;
  }
  return (texte as string).replace(/\{(\w+)\}/g, (tel, nom: string) => {
    const valeur = params[nom];
    return valeur === undefined ? tel : typeof valeur === "number" ? nombre(langue, valeur) : valeur;
  });
}
