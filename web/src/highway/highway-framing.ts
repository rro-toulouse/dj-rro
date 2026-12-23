// Cadrage de la caméra de jeu (PRD M8, #186) :
// une caméra fixe, légèrement en hauteur derrière la ligne de frappe, qui garde le highway centré et
// entier. Au-delà du 16:9, le champ vertical reste celui du 16:9 : le highway garde sa taille et le
// décor s'élargit sur les côtés. En deçà, le champ s'ouvre pour garder la largeur du 16:9. La ligne
// de frappe tombe vers 20 % de la hauteur de l'écran.
//
// Repère de Unity : Y vers le haut, Z vers le bout du highway, X vers la droite. Three.js regarde
// vers −Z : la scène retourne l'axe Z (ou X) en posant la caméra.

import type { HighwayConfig } from "./highway-layout";

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Pose de la caméra : position (mètres), inclinaison vers le bas et champ vertical, en degrés. */
export interface CameraPose {
  position: Vec3;
  pitchDegrees: number;
  verticalFovDegrees: number;
}

/** Pose de référence, calée sur la ligne de frappe (Z = 0) et le bout du highway (Z = 20). */
const POSITION: Vec3 = { x: 0, y: 2.2, z: -3 };
const PITCH = 20;
const REFERENCE_FOV = 52;

const RADIANS = Math.PI / 180;

export class HighwayFraming {
  /** Format de référence : celui dont la largeur est gardée en deçà. */
  static readonly REFERENCE_ASPECT = 16 / 9;

  constructor(readonly config: Readonly<HighwayConfig>) {}

  /** La pose pour un écran de rapport largeur / hauteur `aspect`. */
  for(aspect: number): CameraPose {
    if (!(aspect > 0)) {
      throw new RangeError(`positive aspect ratio expected: ${aspect}`);
    }
    let fov = REFERENCE_FOV;
    if (aspect < HighwayFraming.REFERENCE_ASPECT) {
      // Même champ horizontal qu'en 16:9.
      const demi = (Math.tan((REFERENCE_FOV * RADIANS) / 2) * HighwayFraming.REFERENCE_ASPECT) / aspect;
      fov = (Math.atan(demi) * 2) / RADIANS;
    }
    const echelle = this.config.laneSpacing;
    return {
      position: { x: POSITION.x * echelle, y: POSITION.y * echelle, z: POSITION.z * echelle },
      pitchDegrees: PITCH,
      verticalFovDegrees: fov,
    };
  }

  /** Distance du point `world` à la caméra, le long de son axe. */
  static depth(pose: CameraPose, world: Vec3): number {
    const t = pose.pitchDegrees * RADIANS;
    return -(world.y - pose.position.y) * Math.sin(t) + (world.z - pose.position.z) * Math.cos(t);
  }

  /** Le point à la distance `depth` de la caméra qui se voit en `viewport` : l'inverse de
   * {@link project}. */
  static unproject(pose: CameraPose, aspect: number, viewport: Vec2, depth: number): Vec3 {
    const t = pose.pitchDegrees * RADIANS;
    const tanV = Math.tan((pose.verticalFovDegrees * RADIANS) / 2);
    const x = (viewport.x - 0.5) * 2 * depth * tanV * aspect;
    const y = (viewport.y - 0.5) * 2 * depth * tanV;
    return {
      x: pose.position.x + x,
      y: pose.position.y + y * Math.cos(t) - depth * Math.sin(t),
      z: pose.position.z + y * Math.sin(t) + depth * Math.cos(t),
    };
  }

  /** Position à l'écran du point `world` vu par `pose`, en coordonnées de viewport : (0, 0) en bas à
   * gauche, (1, 1) en haut à droite, comme Unity. */
  static project(pose: CameraPose, aspect: number, world: Vec3): Vec2 {
    const t = pose.pitchDegrees * RADIANS;
    const d = { x: world.x - pose.position.x, y: world.y - pose.position.y, z: world.z - pose.position.z };
    // Axes de la caméra : avant (0, −sin t, cos t) et haut (0, cos t, sin t).
    const x = d.x;
    const y = d.y * Math.cos(t) + d.z * Math.sin(t);
    const z = -d.y * Math.sin(t) + d.z * Math.cos(t);
    const tanV = Math.tan((pose.verticalFovDegrees * RADIANS) / 2);
    const tanH = tanV * aspect;
    return { x: 0.5 + x / (z * tanH) / 2, y: 0.5 + y / (z * tanV) / 2 };
  }
}
