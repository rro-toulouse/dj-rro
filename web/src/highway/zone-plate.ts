// Largeur, jeton et barres de chaque type de Zone (docs/art/notes.md N6, N8 à N12, #229).

import type { HighwayConfig } from "./highway-layout";
import type { Lane, ZoneKind } from "./timeline";

/** Jeton de thème d'une Zone (docs/art/notes.md §1.2) : celui de sa Lane, `accent` pour
 * une Zone de toutes les Lanes (N11), `crossfade` pour les Zones du Crossfader (N9, N12). */
export type ZoneToken = "lane" | "accent" | "crossfade";

/** Une Zone : Lane où la poser, largeur en unités, jeton et barres d'entrée et de sortie
 * (SM_ZoneGate). Le code dessine ses rails et son geste (gestes-de-zone.ts, ligne-ideale.ts, etau.ts). */
export interface ZonePlateShape {
  lane: Lane;
  width: number;
  token: ZoneToken;
  gates: boolean;
}

/** Largeur d'une Zone d'une Lane, en part de `laneSpacing` (N6). */
export const LANE_WIDTH = 0.8;

/** Des butées du Crossfader aux rails d'une Zone de crossfade freestyle (N9), ou à l'étau ouvert d'une
 * Zone de centre forcé (N12) : la ligne idéale reste
 * lisible quand elle est en butée. */
const MARGE_LIBRE = 0.25;

/** Barre d'entrée et de sortie (N6). */
export const GATE_ASSET = "SM_ZoneGate";

export function shape(kind: ZoneKind, lane: Lane, config: Readonly<HighwayConfig>): ZonePlateShape {
  const seule = LANE_WIDTH * config.laneSpacing;
  switch (kind) {
    case "freestyle-crossfade":
      // Le Crossfader est libre d'une butée à l'autre : ses rails sont juste au-delà.
      return { lane: "red", width: 2 * (config.laneSpacing + config.crossfadeShift + MARGE_LIBRE), token: "crossfade", gates: true };
    case "forced-centre":
      // Le Crossfader n'a pas de Lane : son étau, ouvert de cette largeur, se serre au centre. Son
      // entonnoir marque l'entrée et la sortie, sans barres.
      return { lane: "red", width: 2 * (config.laneSpacing + config.crossfadeShift + MARGE_LIBRE), token: "crossfade", gates: false };
    case "euphoria":
      // Son habillage propre (N7) est dans EuphoriaGlyph : pas de barres.
      return { lane, width: seule, token: "lane", gates: false };
  }
  if (lane === "all") {
    // Toutes les Lanes (N11) : comme la ligne de frappe, d'un fil écarté à l'autre plus une
    // demi-plaque de chaque côté, pour couvrir les fils quand ils s'écartent.
    const outer = config.laneSpacing + config.crossfadeShift;
    return { lane, width: 2 * outer + seule, token: "accent", gates: true };
  }
  return { lane, width: seule, token: "lane", gates: true };
}
