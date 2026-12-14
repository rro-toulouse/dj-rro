// La langue de l'interface, réactive (PRD M18) : un `$state` de Svelte 5, que `t` lit. Un composant
// qui affiche `t(...)` se redessine quand la langue change. La langue pilote aussi `<html lang>` et
// les `Intl` (`collateur`, `langue()` pour `DateTimeFormat`).

import { chargerCatalogues } from "./catalogues";
import type { Langue } from "./langues";
import { traduire, type Textes } from "./traduire";
import type { Arguments, Cle } from "./types";

const VIDE = new Map<string, unknown>();

let etat: Textes = $state.raw({ langue: "en", textes: VIDE, anglais: VIDE });
let anglais: Promise<Map<string, unknown>> | null = null;
let demande = 0;

const avertir = (message: string) => {
  if (import.meta.env.DEV) {
    console.warn(message);
  }
};

/** Charge les catalogues de `langue` et la rend active ; la dernière demande l'emporte. */
export async function utiliserLangue(langue: Langue): Promise<void> {
  const numero = ++demande;
  anglais ??= chargerCatalogues("en");
  const [textes, reference] = await Promise.all([langue === "en" ? anglais : chargerCatalogues(langue), anglais]);
  if (numero !== demande) {
    return;
  }
  etat = { langue, textes, anglais: reference };
  if (typeof document !== "undefined") {
    document.documentElement.lang = langue;
  }
}

/** La langue active. */
export function langue(): Langue {
  return etat.langue;
}

/** Le texte de `cle` dans la langue active. */
export function t<K extends Cle>(cle: K, ...params: Arguments<K>): string {
  return traduire(etat, cle, params[0], avertir);
}

const collateurs = new Map<Langue, Intl.Collator>();

/** La comparaison des titres, des artistes et des noms dans la langue active : sans la casse ni les
 * accents, les nombres dans l'ordre. */
export function collateur(): Intl.Collator {
  const l = etat.langue;
  let c = collateurs.get(l);
  if (c === undefined) {
    c = new Intl.Collator(l, { sensitivity: "base", numeric: true });
    collateurs.set(l, c);
  }
  return c;
}
