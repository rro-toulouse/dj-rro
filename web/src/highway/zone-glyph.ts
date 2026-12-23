// Icône d'une Zone du Crossfader (PRD M9 §2.3, #219). Les Zones d'effets, de sample et de scratch
// n'en ont pas : le code dessine leur geste (gestes-de-zone.ts).

import type { ZoneKind } from "./timeline";

/** Icône posée à l'entrée d'une Zone, le geste à y faire : `fader` mixer librement au Crossfader
 * (N9, #230), `centre` garder le Crossfader au centre (N12, #230). */
export type ZoneIcon = "none" | "fader" | "centre";

export function icon(kind: ZoneKind): ZoneIcon {
  switch (kind) {
    case "freestyle-crossfade":
      return "fader";
    case "forced-centre":
      return "centre";
    default:
      return "none";
  }
}

/** Asset de l'icône (fiches N9, N12), `null` pour aucune. */
export function iconAsset(icone: ZoneIcon): string | null {
  switch (icone) {
    case "fader":
      return "SM_IconFader";
    case "centre":
      return "SM_IconCentre";
    default:
      return null;
  }
}
