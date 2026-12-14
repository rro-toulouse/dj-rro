// Un texte que renvoie un modèle de vue (PRD M18) : une clé du catalogue et ses paramètres, et non
// une chaîne. Le composant l'écrit par `tm` dans la langue active, au moment de l'affichage : il
// change donc de langue à chaud. Un paramètre peut être un autre message (le nom d'un Input Device
// dans « Calibrer : {appareil} »), ou un nombre avec son format `Intl.NumberFormat` (« +7,8 »).

import { langue, t } from "./i18n.svelte";
import type { Valeur } from "./traduire";
import type { Cle, ParamsDe } from "./types";

/** Un nombre, écrit par `Intl.NumberFormat` de la langue active avec `format`. */
export interface Nombre {
  readonly nombre: number;
  readonly format?: Intl.NumberFormatOptions;
}

/** Un paramètre de message : un texte, un nombre, un nombre formaté ou un autre message. */
export type Param = Valeur | Nombre | Message;

/** Une clé du catalogue et ses paramètres. */
export type Message = {
  [K in Cle]: [ParamsDe<K>] extends [never]
    ? { readonly cle: K; readonly params?: undefined }
    : { readonly cle: K; readonly params: { readonly [P in ParamsDe<K> & string]: Param } };
}[Cle];

type ParamsMessage<K extends Cle> = [ParamsDe<K>] extends [never]
  ? []
  : [params: { readonly [P in ParamsDe<K> & string]: Param }];

/** Le message `cle`, avec ses paramètres. */
export function message<K extends Cle>(cle: K, ...params: ParamsMessage<K>): Message {
  return (params.length === 0 ? { cle } : { cle, params: params[0] }) as Message;
}

const formats = new Map<string, Intl.NumberFormat>();

function ecrireParam(p: Param): Valeur {
  if (typeof p !== "object") {
    return p;
  }
  if ("cle" in p) {
    return tm(p);
  }
  const cle = `${langue()} ${JSON.stringify(p.format ?? {})}`;
  let format = formats.get(cle);
  if (format === undefined) {
    format = new Intl.NumberFormat(langue(), p.format);
    formats.set(cle, format);
  }
  return format.format(p.nombre);
}

const traduireCle = t as (cle: Cle, params?: Readonly<Record<string, Valeur>>) => string;

/** Le texte de `m` dans la langue active. */
export function tm(m: Message): string {
  if (m.params === undefined) {
    return traduireCle(m.cle);
  }
  const params: Record<string, Valeur> = {};
  for (const [nom, p] of Object.entries(m.params as Record<string, Param>)) {
    params[nom] = ecrireParam(p);
  }
  return traduireCle(m.cle, params);
}
