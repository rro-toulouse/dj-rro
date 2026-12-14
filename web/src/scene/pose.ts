// Pose et jeton des éléments du highway (PRD M14, ticket 3), portés de HighwayView (Unity, PRD M8
// et M9) : `Poser`, `PoserSegment` et `Colorer`. Les assets sont à leur taille réelle pour un écart
// de Lanes d'une unité (docs/art/notes.md). Repère de Unity : repere.ts le passe à Three.js.

import type { WirePoint } from "../highway/crossfade-track";
import type { HighwayConfig, HighwayItem } from "../highway/highway-layout";
import type { GlyphShape } from "../highway/note-glyph";
import type { Theme, ThemeColor } from "../highway/theme";
import * as ZonePlate from "../highway/zone-plate";
import { euler, identite, type Pose } from "./repere";

/** Côté du chevron d'un crossfade, d'un spike ou d'un repère freestyle, en unités. */
export const CHEVRON_SIZE = 0.7;
/** Inclinaison du chevron debout vers le joueur, en degrés : il se lit de face malgré la
 * perspective rasante. */
export const CHEVRON_TILT = 70;
/** Inclinaison du chevron couché d'un scratch, en degrés. */
export const SCRATCH_TILT = -35;
/** Plaque de Zone (SM_ZonePlate, N6) : largeur de l'asset, hauteur de son centre et de son dessus. */
export const PLATE_WIDTH = 0.8;
export const PLATE_Y = -0.02;
export const ZONE_TOP_Y = PLATE_Y + 0.005;

/** Pose de l'élément `item`, de forme `forme`. La tête d'une Note tenue est à son début ; sa
 * traînée va jusqu'à sa fin (traînées, highway.ts). */
export function poseElement(item: HighwayItem, forme: GlyphShape, theme: Theme, config: Readonly<HighwayConfig>): Pose {
  const z = item.zStart;
  const ecart = config.laneSpacing;
  switch (item.kind) {
    case "chord":
      // SM_ChordLink, barre unité en X, d'une Note de l'accord à l'autre, sous les palets.
      return pose((item.x + item.fromX) / 2, 0.05, z, identite(), Math.abs(item.x - item.fromX), 1, 1);
    case "zone": {
      // À plat sous les Notes, étirée sur la Zone, à la largeur de sa forme.
      const largeur = ZonePlate.shape(item.zoneKind, item.lane, config).width;
      return pose(item.x, PLATE_Y, (item.zStart + item.zEnd) / 2, identite(), largeur / PLATE_WIDTH, 1, item.zEnd - item.zStart);
    }
    case "scratch": {
      // Couché dans la Lane, pointé vers l'horizon (+Z), ou d'un demi-tour vers le joueur.
      const cap = forme === "chevron-back" ? 180 : 0;
      return pose(item.x, 0.15, z, euler(SCRATCH_TILT, 0, 0).multiply(euler(0, cap, 0)), ecart, 1, ecart);
    }
    case "crossfade":
    case "spike":
    case "freestyle": {
      // Sur la cible, pointé dans le sens du geste. Les chevrons pointent vers leur −X local.
      let sens = item.x - item.fromX;
      if (Math.abs(sens) < 1e-4) {
        sens = item.x;
      }
      const rotation = euler(0, sens < 0 ? 0 : 180, 0).multiply(euler(CHEVRON_TILT, 0, 0));
      return pose(item.x, 0.35, item.zStart, rotation, CHEVRON_SIZE, CHEVRON_SIZE, CHEVRON_SIZE);
    }
    default: {
      // Le palet, son pied à Y = 0, à la hauteur de sa forme.
      const forme = theme.shape(item.lane);
      const hauteur = forme === "tall" ? 0.45 : forme === "diamond" ? 0.32 : 0.2;
      return pose(item.x, hauteur / 2, z, identite(), ecart, 1, 1);
    }
  }
}

/** Pose d'un ruban unité (1 m en Z) de `a` à `b`, à la hauteur `y`, étiré à leur distance. */
export function poseSegment(a: WirePoint, b: WirePoint, y: number): Pose {
  const dz = b.z - a.z;
  const dx = b.x - a.x;
  const longueur = Math.hypot(dz, dx);
  return pose((a.x + b.x) / 2, y, (a.z + b.z) / 2, euler(0, (Math.atan2(dx, dz) * 180) / Math.PI, 0), 1, 1, longueur);
}

/** Pose sans rotation, à l'échelle `s` sur les trois axes. */
export function posePoint(x: number, y: number, z: number, s = 1): Pose {
  return pose(x, y, z, identite(), s, s, s);
}

export function pose(
  x: number,
  y: number,
  z: number,
  rotation: Pose["rotation"],
  sx: number,
  sy: number,
  sz: number,
): Pose {
  return { position: { x, y, z }, rotation, scale: { x: sx, y: sy, z: sz } };
}

/** Jeton d'un élément et intensité de son émission, avant l'état de la Note. */
export interface Jeton {
  token: ThemeColor;
  eclat: number;
}

/** Jeton d'une plaque de Zone : sa Lane, Accent pour toutes les Lanes (N11), Crossfade pour les
 * Zones du Crossfader (N9, N12). */
export function jetonZone(item: HighwayItem, theme: Theme, config: Readonly<HighwayConfig>): ThemeColor {
  switch (ZonePlate.shape(item.zoneKind, item.lane, config).token) {
    case "accent":
      return theme.accent;
    case "crossfade":
      return theme.crossfade;
    default:
      return theme.lane(item.lane);
  }
}

/** Jeton d'un élément du highway (`Colorer` de HighwayView). */
export function jetonElement(item: HighwayItem, theme: Theme, config: Readonly<HighwayConfig>): Jeton {
  switch (item.kind) {
    case "chord":
      return { token: theme.accent, eclat: theme.noteGlow * 0.6 };
    case "crossfade":
      return { token: theme.crossfade, eclat: theme.noteGlow };
    case "spike":
      return { token: theme.spike, eclat: theme.noteGlow };
    case "zone":
      return { token: jetonZone(item, theme, config), eclat: theme.zoneGlow };
    default:
      // Une Note de Lane, et un repère freestyle : la Lane visée (N16).
      return { token: theme.lane(item.lane), eclat: theme.noteGlow };
  }
}
