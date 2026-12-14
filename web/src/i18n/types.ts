// Le type des clés et de leurs paramètres (PRD M18), déduit du catalogue anglais. Chaque fichier de
// cles/, généré depuis en/<écran>.json par tests/i18n/catalogues.test.ts, ajoute son écran à
// `Catalogues` : un écran de plus ne touche aucune liste commune.

import type { Valeur } from "./traduire";

/** Pour chaque écran, ses clés et le nom de leurs paramètres (`never` : aucun). */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- complétée par cles/
export interface Catalogues {}

type Ecran = keyof Catalogues & string;

/** Une clé du catalogue, préfixée par son écran : `bibliotheque.vide`. */
export type Cle = { [E in Ecran]: `${E}.${keyof Catalogues[E] & string}` }[Ecran];

/** Le nom des paramètres de la clé `K`. */
export type ParamsDe<K extends string> = K extends `${infer E}.${infer C}`
  ? E extends Ecran
    ? C extends keyof Catalogues[E]
      ? Catalogues[E][C]
      : never
    : never
  : never;

/** Les arguments de `t` après la clé : rien, ou chacun de ses paramètres. */
export type Arguments<K extends Cle> = [ParamsDe<K>] extends [never]
  ? []
  : [params: Record<ParamsDe<K> & string, Valeur>];
