// Les erreurs que voit le joueur (PRD M18, ticket 6) : une erreur porte une clé du catalogue
// `erreurs` et ses paramètres, et `texteErreur` la traduit à l'affichage, dans la langue active. Un
// paramètre peut être une autre erreur, une cause par exemple : elle est traduite à son tour.
// Une `Error` interne, que le joueur ne devrait pas voir, garde son message anglais, derrière
// « Erreur inattendue ».

import { t } from "./i18n.svelte";
import type { Cle, ParamsDe } from "./types";

/** Une clé du catalogue `erreurs`. */
export type CleErreur = Extract<Cle, `erreurs.${string}`>;

/** Les arguments d'une `ErreurJoueur` après la clé : rien, ou chacun de ses paramètres. */
type ArgumentsErreur<K extends CleErreur> = [ParamsDe<K>] extends [never] ? [] : [params: Record<ParamsDe<K> & string, unknown>];

/** Une erreur affichable : une clé du catalogue et ses valeurs. Son `message` est son texte dans la
 * langue active, au moment où on le lit. */
export class ErreurAffichable extends Error {
  constructor(
    readonly cle: CleErreur,
    readonly valeurs: Readonly<Record<string, unknown>>,
  ) {
    super();
    this.name = "ErreurAffichable";
    Object.defineProperty(this, "message", {
      get: () => texteErreur(this),
      enumerable: false,
      configurable: true,
    });
  }
}

/** Une erreur pour le joueur, levée par le code du jeu : la clé et ses paramètres sont typés. */
export class ErreurJoueur<K extends CleErreur = CleErreur> extends ErreurAffichable {
  constructor(cle: K, ...params: ArgumentsErreur<K>) {
    super(cle, params[0] ?? {});
    this.name = "ErreurJoueur";
  }
}

/** Une valeur de paramètre telle qu'on l'affiche. Une erreur interne en paramètre (une cause) donne
 * son message : le texte qui l'entoure dit déjà ce qui a échoué. */
function valeur(v: unknown): string | number {
  if (typeof v === "string" || typeof v === "number") {
    return v;
  }
  if (v instanceof ErreurAffichable) {
    return texteErreur(v);
  }
  return v instanceof Error ? v.message : String(v);
}

/** Le texte de l'erreur `e` dans la langue active. */
export function texteErreur(e: unknown): string {
  if (e instanceof ErreurAffichable) {
    const params = Object.fromEntries(Object.entries(e.valeurs).map(([nom, v]) => [nom, valeur(v)]));
    return (t as (cle: string, params: Record<string, string | number>) => string)(e.cle, params);
  }
  return t("erreurs.inattendue", {
    detail: e instanceof Error ? e.message : String(e),
  });
}
