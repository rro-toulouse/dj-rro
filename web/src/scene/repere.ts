// Repère de la scène (PRD M14, ticket 3). La logique du highway, portée de Unity, pose ses objets
// dans le repère de Unity : X vers la droite, Y vers le haut, Z vers le bout du highway. Three.js
// regarde vers −Z : un point (X, Y, Z) de Unity s'y lit (X, Y, −Z), et les assets .glb sont déjà
// retournés de la même façon (ADR 0011, amendé). Une pose de Unity passe donc dans Three.js par le
// miroir M = diag(1, 1, −1) : position retournée en Z, rotation R conjuguée en M·R·M, échelle
// inchangée.

import { Euler, Quaternion, type Object3D, type PerspectiveCamera } from "three";
import type { CameraPose, Vec3 } from "../highway/highway-framing";

export type { Vec3 };

/** Pose d'un objet dans le repère de Unity : position, rotation et échelle locales. */
export interface Pose {
  position: Vec3;
  rotation: Quaternion;
  scale: Vec3;
}

const DEGRES = Math.PI / 180;

/** `Quaternion.Euler(x, y, z)` de Unity, en degrés : Z, puis X, puis Y. */
export function euler(x: number, y: number, z: number): Quaternion {
  return new Quaternion().setFromEuler(new Euler(x * DEGRES, y * DEGRES, z * DEGRES, "YXZ"));
}

/** La rotation identité. */
export const identite = (): Quaternion => new Quaternion();

/** Pose `objet` dans Three.js d'après une pose du repère de Unity. */
export function appliquerPose(pose: Pose, objet: Object3D): void {
  objet.position.set(pose.position.x, pose.position.y, -pose.position.z);
  // M·R·M : les composantes X et Y du quaternion changent de signe.
  const q = pose.rotation;
  objet.quaternion.set(-q.x, -q.y, q.z, q.w);
  objet.scale.set(pose.scale.x, pose.scale.y, pose.scale.z);
}

/** Pose la caméra de Three.js selon le cadrage du highway (HighwayFraming) : inclinée vers le bas
 * de `pitchDegrees`, au champ vertical donné. */
export function poserCamera(pose: CameraPose, aspect: number, camera: PerspectiveCamera): void {
  appliquerPose(
    { position: pose.position, rotation: euler(pose.pitchDegrees, 0, 0), scale: { x: 1, y: 1, z: 1 } },
    camera,
  );
  camera.fov = pose.verticalFovDegrees;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
}
