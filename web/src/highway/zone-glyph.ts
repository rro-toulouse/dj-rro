// Habillage d'une Zone selon son type (PRD M9 §2.3, #219).

import type { Theme, ThemeColor } from "./theme";
import type { Lane, ZoneKind } from "./timeline";

/** Icône posée à l'entrée d'une Zone, le geste à y faire : `dial` tourner la molette d'effets,
 * `pad` appuyer sur le bouton de la Lane pour jouer le sample, `fader` mixer librement au
 * Crossfader (N9, #230), `centre` garder le Crossfader au centre (N12, #230). */
export type ZoneIcon = "none" | "dial" | "pad" | "fader" | "centre";

/** Pas entre deux rayures d'une Scratch Zone, et marge aux bords, en unités. */
export const STRIPE_PERIOD = 0.6;
export const STRIPE_MARGIN = 0.3;

export function icon(kind: ZoneKind): ZoneIcon {
  switch (kind) {
    case "effect":
      return "dial";
    case "sample":
      return "pad";
    case "freestyle-crossfade":
      return "fader";
    case "forced-centre":
      return "centre";
    default:
      return "none";
  }
}

/** Asset de l'icône (fiches N6, N8, N9, N12), `null` pour aucune. */
export function iconAsset(icone: ZoneIcon): string | null {
  switch (icone) {
    case "dial":
      return "SM_IconDial";
    case "pad":
      return "SM_IconPad";
    case "fader":
      return "SM_IconFader";
    case "centre":
      return "SM_IconCentre";
    default:
      return null;
  }
}

/** Jeton des arêtes de l'icône (§1.2) : Crossfade pour les Zones du Crossfader (N9, N12), Accent
 * pour une Zone sur toutes les Lanes (N11), sinon la Lane de la Zone. */
export function iconToken(kind: ZoneKind, lane: Lane, theme: Theme): ThemeColor {
  if (kind === "freestyle-crossfade" || kind === "forced-centre") {
    return theme.crossfade;
  }
  return lane === "all" ? theme.accent : theme.lane(lane);
}

/** Une Scratch Zone est rayée en oblique : on y scratche librement. */
export const striped = (kind: ZoneKind): boolean => kind === "scratch";

/** Remplace `centres` par les profondeurs des rayures d'une Zone de `zStart` à `zEnd` : une tous
 * les `STRIPE_PERIOD` à partir de la marge, ou une seule au milieu d'une Zone trop courte. */
export function stripes(zStart: number, zEnd: number, centres: number[]): void {
  centres.length = 0;
  for (let z = zStart + STRIPE_MARGIN; z <= zEnd - STRIPE_MARGIN + 1e-4; z += STRIPE_PERIOD) {
    centres.push(arrondi4(z));
  }
  if (centres.length === 0 && zEnd > zStart) {
    centres.push(arrondi4((zStart + zEnd) / 2));
  }
}

const arrondi4 = (x: number) => Math.round(x * 1e4) / 1e4;
