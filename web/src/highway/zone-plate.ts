// Plaque de chaque type de Zone (docs/art/notes.md N6, N8 à N12, #229).

import type { HighwayConfig } from "./highway-layout";
import type { Lane, ZoneKind } from "./timeline";

/** Jeton de thème d'une plaque de Zone (docs/art/notes.md §1.2) : celui de sa Lane, `accent` pour
 * une Zone de toutes les Lanes (N11), `crossfade` pour les Zones du Crossfader (N9, N12). */
export type ZoneToken = "lane" | "accent" | "crossfade";

/** Plaque d'une Zone : Lane où la poser, largeur en unités, jeton, barres d'entrée et de sortie
 * (SM_ZoneGate) et plaque (SM_ZonePlate) ; sans plaque, le code dessine ses rails et son geste
 * (gestes-de-zone.ts). */
export interface ZonePlateShape {
  lane: Lane;
  width: number;
  token: ZoneToken;
  gates: boolean;
  plate: boolean;
}

/** Largeur de SM_ZonePlate, en part de `laneSpacing` (N6). */
export const LANE_WIDTH = 0.8;

/** Des butées du Crossfader aux rails d'une Zone de crossfade freestyle (N9) : la ligne idéale reste
 * lisible quand elle est en butée. */
const MARGE_LIBRE = 0.25;

/** Barre d'entrée et de sortie (N6). */
export const GATE_ASSET = "SM_ZoneGate";

export function shape(kind: ZoneKind, lane: Lane, config: Readonly<HighwayConfig>): ZonePlateShape {
  const seule = LANE_WIDTH * config.laneSpacing;
  switch (kind) {
    case "freestyle-crossfade":
      // Le Crossfader est libre d'une butée à l'autre : ses rails sont juste au-delà.
      return { lane: "red", width: 2 * (config.laneSpacing + config.crossfadeShift + MARGE_LIBRE), token: "crossfade", gates: true, plate: false };
    case "forced-centre":
      // Le Crossfader n'a pas de Lane : sa plaque est au centre, sur la Lane Red.
      return { lane: "red", width: seule, token: "crossfade", gates: true, plate: true };
    case "euphoria":
      // Son habillage propre (N7) est dans EuphoriaGlyph : la plaque seule, sans barres.
      return { lane, width: seule, token: "lane", gates: false, plate: true };
  }
  if (lane === "all") {
    // Toutes les Lanes (N11) : comme la ligne de frappe, d'un fil écarté à l'autre plus une
    // demi-plaque de chaque côté, pour couvrir les fils quand ils s'écartent.
    const outer = config.laneSpacing + config.crossfadeShift;
    return { lane, width: 2 * outer + seule, token: "accent", gates: true, plate: false };
  }
  return { lane, width: seule, token: "lane", gates: true, plate: false };
}
