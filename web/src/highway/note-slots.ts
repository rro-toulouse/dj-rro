// Peinture des slots M_Body, M_Edge, M_Core et M_Fill selon le thème, le jeton de la fiche et l'état de la
// Note (docs/art/notes.md §1.2, §1.5, #227). La
// scène l'applique aux matériaux.

import type { NoteLook } from "./highway-feedback";
import { ThemeColor, type Theme } from "./theme";

/**
 * Slot de matériau d'un asset du highway :
 * - `none` : un asset sans slots (icônes, rayures...), peint d'un bloc au matériau néon ;
 * - `body` : volume du solide, presque noir, sans émission ;
 * - `edge` : arêtes lumineuses, jeton du thème × noteGlow ; c'est lui qui porte le bloom ;
 * - `core` : cœur clair d'une Note (barre d'un palet, tête d'un scratch), le jeton tiré vers le blanc ;
 * - `fill` : remplissage des Zones et des traînées, jeton, émission faible, translucide.
 */
export type MaterialSlot = "none" | "body" | "edge" | "core" | "fill";

/** Ambiance du highway qui teinte les arêtes (§1.5). */
export type NoteMood = "normal" | "rewind";

/** Peinture d'un slot : couleur, intensité d'émission et opacité. */
export interface SlotPaint {
  color: ThemeColor;
  emission: number;
  alpha: number;
}

/** ≈ #06080C : le corps sombre sous les arêtes. */
export const BODY_COLOR = new ThemeColor(0.024, 0.031, 0.047);

/** Opacité du remplissage. */
export const FILL_ALPHA = 0.35;

/** Arête d'une Note ratée : part de son émission, et sa couleur. */
export const MISSED_EDGE = 0.2;
export const MISSED_COLOR = new ThemeColor(0.5, 0.5, 0.5);

/** Cœur d'une Note : part de blanc mêlée à son jeton, et son éclat relatif à celui de l'arête. */
export const CORE_WHITE = 0.75;
export const CORE_GLOW = 1.5;
const BLANC = new ThemeColor(1, 1, 1);

/** Part de la couleur du Rewind mêlée aux arêtes. */
export const MOOD_BLEND = 0.5;

/** Slot désigné par un nom de matériau : « M_Edge », « M_Edge.001 » (doublon Blender) ou
 * « M_Edge (Instance) » (copie Unity). */
export function fromName(name: string | null | undefined): MaterialSlot {
  if (!name) {
    return "none";
  }
  switch (name.split(/[. ]/, 1)[0]) {
    case "M_Body":
      return "body";
    case "M_Edge":
      return "edge";
    case "M_Core":
      return "core";
    case "M_Fill":
      return "fill";
    default:
      return "none";
  }
}

/** En Euphoria, les Notes gardent la couleur de leur Lane : le filtre fait l'ambiance (ADR 0022). */
export function mood(rewinding: boolean): NoteMood {
  return rewinding ? "rewind" : "normal";
}

export function paint(slot: MaterialSlot, token: ThemeColor, theme: Theme, look: NoteLook, ambiance: NoteMood): SlotPaint {
  switch (slot) {
    case "body":
      return { color: BODY_COLOR, emission: 0, alpha: 1 };
    case "fill":
      return { color: token, emission: theme.zoneGlow * look.glow, alpha: FILL_ALPHA };
    default: {
      if (look.missed) {
        return { color: MISSED_COLOR, emission: theme.noteGlow * MISSED_EDGE, alpha: 1 };
      }
      const couleur = ambiance === "rewind" ? melanger(token, theme.rewindColor, MOOD_BLEND) : token;
      const eclat = theme.noteGlow * look.glow;
      return slot === "core"
        ? { color: melanger(couleur, BLANC, CORE_WHITE), emission: eclat * CORE_GLOW, alpha: 1 }
        : { color: couleur, emission: eclat, alpha: 1 };
    }
  }
}

function melanger(a: ThemeColor, b: ThemeColor, t: number): ThemeColor {
  return new ThemeColor(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
}
