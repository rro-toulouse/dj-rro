// Le mapping du clavier (PRD M16, ticket 4) : une touche par action de jeu, stockée par `code`, la
// position physique de la touche (comme l'Input System de M7b). Toutes les actions se remappent ;
// Échap, la pause, reste fixe. Un conflit échange les deux touches, et « Par défaut » remet le
// mapping de M7b (KeyboardTurntable, Unity).

import type { Cle } from "../i18n/types";

/** Les actions de jeu du clavier, dans l'ordre de l'écran des réglages. */
export const ACTIONS = [
  "green",
  "red",
  "blue",
  "euphoria",
  "crossfaderGauche",
  "crossfaderDroite",
  "scratchAvant",
  "scratchArriere",
  "rewind",
] as const;

export type Action = (typeof ACTIONS)[number];

/** Le `code` de la touche de chaque action. */
export type Mapping = Readonly<Record<Action, string>>;

/** La pause : fixe, hors du mapping. */
export const TOUCHE_PAUSE = "Escape";

/** Le mapping de M7b : A S D pour les boutons de Lane, Espace pour l'Euphoria, ← → pour le
 * Crossfader, ↑ ↓ pour la platine ; et R pour le Rewind (#71). */
export const MAPPING_PAR_DEFAUT: Mapping = Object.freeze({
  green: "KeyA",
  red: "KeyS",
  blue: "KeyD",
  euphoria: "Space",
  crossfaderGauche: "ArrowLeft",
  crossfaderDroite: "ArrowRight",
  scratchAvant: "ArrowUp",
  scratchArriere: "ArrowDown",
  rewind: "KeyR",
});

/** Le nom de chaque action à l'écran. */
export const NOMS_ACTIONS = {
  green: "reglages.action.green",
  red: "reglages.action.red",
  blue: "reglages.action.blue",
  euphoria: "reglages.action.euphoria",
  crossfaderGauche: "reglages.action.crossfaderGauche",
  crossfaderDroite: "reglages.action.crossfaderDroite",
  scratchAvant: "reglages.action.scratchAvant",
  scratchArriere: "reglages.action.scratchArriere",
  rewind: "reglages.action.rewind",
} as const satisfies Record<Action, Cle>;

/** Donne `code` à `action`. L'action qui l'avait prend l'ancienne touche de `action` : les deux
 * s'échangent. Échap ne se donne pas : le mapping reste tel quel. */
export function remapper(mapping: Mapping, action: Action, code: string): Mapping {
  if (code === TOUCHE_PAUSE || code === "") {
    return mapping;
  }
  const nouveau: Record<Action, string> = { ...mapping };
  const occupee = ACTIONS.find((a) => mapping[a] === code);
  if (occupee !== undefined) {
    nouveau[occupee] = mapping[action];
  }
  nouveau[action] = code;
  return nouveau;
}

/** Le mapping gardé, relu : une action absente prend sa touche par défaut, une action inconnue est
 * ignorée. Dans un mapping d'avant la touche Rewind, le joueur garde ses touches : si R est prise, le
 * Rewind a Retour arrière. Une valeur illisible, Échap ou deux actions sur la même touche rendent le
 * mapping par défaut. */
export function mappingLu(brut: unknown): Mapping {
  if (typeof brut !== "object" || brut === null || Array.isArray(brut)) {
    return MAPPING_PAR_DEFAUT;
  }
  const lu: Record<Action, string> = { ...MAPPING_PAR_DEFAUT };
  for (const action of ACTIONS) {
    if (action in brut) {
      const code = (brut as Record<string, unknown>)[action];
      if (typeof code !== "string" || code === "" || code === TOUCHE_PAUSE) {
        return MAPPING_PAR_DEFAUT;
      }
      lu[action] = code;
    }
  }
  if (!("rewind" in brut) && ACTIONS.some((a) => a !== "rewind" && lu[a] === lu.rewind)) {
    lu.rewind = "Backspace";
  }
  return new Set(Object.values(lu)).size === ACTIONS.length ? lu : MAPPING_PAR_DEFAUT;
}

/** Ce que `navigator.keyboard.getLayoutMap()` rend : le caractère de chaque `code`. */
export type Disposition = ReadonlyMap<string, string>;

/** Le libellé d'une touche : son caractère dans la disposition du clavier, sinon son `code`. */
export function libelle(code: string, disposition: Disposition | null): string {
  const caractere = disposition?.get(code);
  return caractere === undefined || caractere.trim() === "" ? code : caractere.toUpperCase();
}

/** La disposition du clavier, ou `null` sans `navigator.keyboard` (Firefox, Safari) ou si elle est
 * refusée. */
export async function dispositionDuClavier(): Promise<Disposition | null> {
  const clavier = (globalThis.navigator as { keyboard?: { getLayoutMap(): Promise<Disposition> } } | undefined)?.keyboard;
  try {
    return (await clavier?.getLayoutMap()) ?? null;
  } catch {
    return null;
  }
}

/** Ce que la capture lit d'un `KeyboardEvent`. */
export interface ToucheCapturee {
  readonly code: string;
  preventDefault(): void;
}

/** Le remappage à l'écran : on choisit une action, le `keydown` suivant lui donne sa touche ; Échap
 * annule. */
export class CaptureTouche {
  private action: Action | null = null;

  constructor(private mapping_: Mapping) {}

  get mapping(): Mapping {
    return this.mapping_;
  }

  /** L'action qui attend sa touche, ou `null`. */
  get enCours(): Action | null {
    return this.action;
  }

  capturer(action: Action): void {
    this.action = action;
  }

  /** Renvoie `true` si la touche a été prise par la capture. */
  keydown(e: ToucheCapturee): boolean {
    if (this.action === null) {
      return false;
    }
    e.preventDefault();
    if (e.code !== TOUCHE_PAUSE) {
      this.mapping_ = remapper(this.mapping_, this.action, e.code);
    }
    this.action = null;
    return true;
  }

  parDefaut(): void {
    this.action = null;
    this.mapping_ = MAPPING_PAR_DEFAUT;
  }
}
