// Forme et traînée d'un élément du highway : elles disent quel geste faire (PRD M9 §2.2, #218).

import type { WirePoint } from "./crossfade-track";
import type { HighwayItem } from "./highway-layout";
import type { NoteShape } from "./theme";

/**
 * - `puck` : palet, appuyer sur le bouton de la Lane ;
 * - `chevron-forward` / `chevron-back` : chevron vers l'horizon / vers le joueur, scratch vers le
 *   haut / vers le bas ;
 * - `chevron-both` : double chevron, scratch dans les deux sens ;
 * - `chevron-side` : chevron debout, pointé à gauche ou à droite, crossfade ;
 * - `chevron-spike` : chevron debout à crochet de retour, spike, un aller-retour (N14) ;
 * - `chevron-outline` : chevron debout évidé, repère de crossfade freestyle, facultatif (N16) ;
 * - `link` : barre de liaison entre les Notes d'un accord ;
 * - `plate` : bande à plat, une Zone.
 */
export type GlyphShape =
  | "puck"
  | "chevron-forward"
  | "chevron-back"
  | "chevron-both"
  | "chevron-side"
  | "chevron-spike"
  | "chevron-outline"
  | "link"
  | "plate";

/** Traînée d'une Note tenue, de sa tête à sa fin : trait droit (garder le bouton appuyé) ou zigzag
 * (scratcher sans s'arrêter). */
export type TailShape = "none" | "straight" | "zigzag";

/** Pas entre deux pointes du zigzag, et écart d'une pointe au centre de la Lane, en unités. */
export const ZIGZAG_PERIOD = 0.5;
export const ZIGZAG_AMPLITUDE = 0.2;

/** Assets du fil des Stems (N5, N14) : le ruban unité étiré par le code et le nœud de ses angles. */
export const WIRE_ASSETS = { segment: "SM_WireSegment", joint: "SM_WireJoint" } as const;

export function shape(item: HighwayItem): GlyphShape {
  switch (item.kind) {
    case "scratch":
      return item.direction === "up" ? "chevron-forward" : item.direction === "down" ? "chevron-back" : "chevron-both";
    case "crossfade":
      return "chevron-side";
    case "spike":
      return "chevron-spike";
    case "freestyle":
      return "chevron-outline";
    case "chord":
      return "link";
    case "zone":
      return "plate";
    default:
      return "puck";
  }
}

/** Asset d'une forme (docs/art/notes.md §3) : le palet suit la forme des Notes de sa Lane
 * (« Contraste élevé ») ; scratch haut et bas partagent leur chevron, tourné par le code. */
export function asset(glyph: GlyphShape, noteShape: NoteShape): string {
  switch (glyph) {
    case "chevron-forward":
    case "chevron-back":
      return "SM_NoteScratch";
    case "chevron-both":
      return "SM_ChevronDouble";
    case "chevron-side":
      return "SM_Chevron";
    case "chevron-spike":
      return "SM_ChevronSpike";
    case "chevron-outline":
      return "SM_ChevronOutline";
    case "link":
      return "SM_ChordLink";
    case "plate":
      return "SM_ZonePlate";
    default:
      return noteShape === "diamond" ? "SM_NoteTapDiamond" : noteShape === "tall" ? "SM_NoteTapTall" : "SM_NoteTap";
  }
}

/** Assets d'une traînée : le segment unité étiré par le code, et la pièce posée à son bout (butée
 * d'une traînée droite) ou à chaque pointe (nœud du zigzag). */
export function tailAssets(tail: TailShape): { segment: string; piece: string } {
  return tail === "zigzag"
    ? { segment: "SM_TailZigzag", piece: "SM_TailJoint" }
    : { segment: "SM_TailStraight", piece: "SM_TailStop" };
}

/** Une Note tenue (fin après le début) a une traînée ; zigzag pour un scratch toutes directions. */
export function tail(item: HighwayItem): TailShape {
  if (item.zEnd <= item.zStart) {
    return "none";
  }
  switch (item.kind) {
    case "tap":
    case "freestyle":
      return "straight";
    case "scratch":
      return item.direction === "any" ? "zigzag" : "straight";
    default:
      return "none";
  }
}

/** Remplace `points` par un zigzag autour de l'abscisse `x`, de `zStart` à `zEnd` : il part du
 * centre de la Lane, alterne de part et d'autre à chaque demi-pas, puis revient au centre. */
export function zigzag(x: number, zStart: number, zEnd: number, points: WirePoint[]): void {
  points.length = 0;
  points.push({ z: zStart, x });
  let cote = 1;
  for (let z = zStart + ZIGZAG_PERIOD / 2; z < zEnd; z += ZIGZAG_PERIOD) {
    points.push({ z, x: x + cote * ZIGZAG_AMPLITUDE });
    cote = -cote;
  }
  points.push({ z: zEnd, x });
}
