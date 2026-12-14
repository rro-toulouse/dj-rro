// Où poser les rails et les portiques des phrases Euphoria (docs/art/notes.md, fiche N7, #231).
// Une phrase n'a pas de plaque : ses rails la remplacent.

import type { HighwayLayout } from "./highway-layout";
import type { Zone, ZoneKind } from "./timeline";

/** `rail` : rail lumineux sur un bord du highway, pendant toute la phrase (un segment unité étiré) ;
 * `gate` : portique demi-octogonal à l'entrée ; `gate-low` : portique bas qui ferme la phrase. */
export type EuphoriaPart = "rail" | "gate" | "gate-low";

/** Une pièce à poser : `x` l'abscisse, `zStart` et `zEnd` la profondeur (égales pour un portique),
 * bornées entre la ligne de frappe et le bout du highway. `index` : la Zone de la phrase. `missed` :
 * la pièce passe à l'état « Ratée » (§1.5), rails et portique de fin d'une phrase ratée (#364). */
export interface EuphoriaPiece {
  part: EuphoriaPart;
  index: number;
  x: number;
  zStart: number;
  zEnd: number;
  missed: boolean;
}

/** Abscisse des rails : hors des fils écartés (±1,6), en unités. */
export const RAIL_X = 1.7;

export const is = (kind: ZoneKind): boolean => kind === "euphoria";

export function asset(part: EuphoriaPart): string {
  return part === "gate" ? "SM_EuphoriaGate" : part === "gate-low" ? "SM_EuphoriaGateLow" : "SM_EuphoriaRail";
}

/** La phrase en cours à `songPositionFrames` : la dernière Zone Euphoria commencée, −1 sans. Le Judge
 * ne dit ratée que cette phrase-là. */
export function enCours(zones: readonly Zone[], songPositionFrames: number): number {
  let index = -1;
  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i];
    if (is(zone.kind) && zone.startFrames <= songPositionFrames && (index < 0 || zone.startFrames >= zones[index].startFrames)) {
      index = i;
    }
  }
  return index;
}

/** Remplace `pieces` par celles des phrases visibles à `displayFrames` : deux rails de la ligne de
 * frappe (ou de l'entrée) jusqu'au bout (ou à la fin), et chaque portique dont la position est entre
 * la ligne de frappe et le bout. Comme une Zone, rien ne dépasse derrière. Les rails et le portique
 * de fin de la phrase `ratee` (index de Zone, −1 sans) sont ratés ; son entrée, déjà passée, non. */
export function pieces(
  layout: HighwayLayout,
  zones: readonly Zone[],
  displayFrames: number,
  sortie: EuphoriaPiece[],
  ratee = -1,
): void {
  sortie.length = 0;
  const longueur = layout.config.length;
  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i];
    if (!is(zone.kind)) {
      continue;
    }
    const debut = layout.z(zone.startFrames, displayFrames);
    const fin = layout.z(zone.endFrames, displayFrames);
    if (fin <= 0 || debut > longueur) {
      continue;
    }
    const [a, b] = [Math.max(0, debut), Math.min(longueur, fin)];
    const missed = i === ratee;
    sortie.push({ part: "rail", index: i, x: -RAIL_X, zStart: a, zEnd: b, missed });
    sortie.push({ part: "rail", index: i, x: RAIL_X, zStart: a, zEnd: b, missed });
    if (debut >= 0) {
      sortie.push({ part: "gate", index: i, x: 0, zStart: debut, zEnd: debut, missed: false });
    }
    if (fin <= longueur) {
      sortie.push({ part: "gate-low", index: i, x: 0, zStart: fin, zEnd: fin, missed });
    }
  }
}
