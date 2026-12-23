// Icône d'une Zone de centre forcé (PRD M9 §2.3, #219). Les autres n'en ont pas : le code dessine leur
// geste (gestes-de-zone.ts, ligne-ideale.ts).

import type { ZoneKind } from "./timeline";

/** Icône posée à l'entrée d'une Zone, le geste à y faire : `centre` garder le Crossfader au
 * centre (N12, #230). */
export type ZoneIcon = "none" | "centre";

export function icon(kind: ZoneKind): ZoneIcon {
  switch (kind) {
    case "forced-centre":
      return "centre";
    default:
      return "none";
  }
}

/** Asset de l'icône (fiche N12), `null` pour aucune. */
export function iconAsset(icone: ZoneIcon): string | null {
  switch (icone) {
    case "centre":
      return "SM_IconCentre";
    default:
      return null;
  }
}
