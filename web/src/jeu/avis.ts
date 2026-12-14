// Les avis du jeu (PRD M18) : ce que le joueur doit savoir sans que ce soit une erreur (un import, un
// doublon, le nettoyage). Le jeu garde une clé du catalogue et ses paramètres, pas un texte : l'avis
// est traduit au rendu, et change de langue à chaud.

import { t } from "../i18n/i18n.svelte";
import type { Arguments, Cle } from "../i18n/types";

/** Un avis : une clé et ses paramètres. */
export type Avis = { [K in Cle]: { cle: K; params: Arguments<K> } }[Cle];

/** L'avis de la clé `cle`, avec ses paramètres. */
export function unAvis<K extends Cle>(cle: K, ...params: Arguments<K>): Avis {
  return { cle, params } as unknown as Avis;
}

/** Le texte de l'avis dans la langue active. */
export function texteAvis(avis: Avis): string {
  return (t as (cle: Cle, ...params: unknown[]) => string)(avis.cle, ...avis.params);
}
