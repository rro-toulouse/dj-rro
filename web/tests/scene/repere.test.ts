// Passage du repère de Unity, celui de la logique du highway, au repère de Three.js (PRD M14,
// ticket 3) : un point (X, Y, Z) de Unity se lit (X, Y, −Z) dans Three.js (ADR 0011, amendé), et
// les assets .glb sont déjà retournés de la même façon.

import { Object3D, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { HighwayFraming } from "../../src/highway/highway-framing";
import { DEFAULT_HIGHWAY_CONFIG } from "../../src/highway/highway-layout";
import { appliquerPose, euler, poserCamera, type Pose } from "../../src/scene/repere";

/** Applique `q` (repère de Unity) à `v`. */
const tourner = (q: Quaternion, v: Vector3) => v.clone().applyQuaternion(q);

describe("euler", () => {
  it("compose comme Quaternion.Euler de Unity : Z, puis X, puis Y", () => {
    // Un quart de tour autour de Y amène l'avant (+Z) à droite (+X), comme dans Unity.
    const droite = tourner(euler(0, 90, 0), new Vector3(0, 0, 1));
    expect(droite.x).toBeCloseTo(1, 6);
    expect(droite.z).toBeCloseTo(0, 6);
    // Un quart de tour autour de X amène le haut (+Y) vers l'avant (+Z).
    const avant = tourner(euler(90, 0, 0), new Vector3(0, 1, 0));
    expect(avant.z).toBeCloseTo(1, 6);
    // Euler(90, 90, 0) : X d'abord, puis Y. Le haut part vers l'avant, puis à droite.
    const compose = tourner(euler(90, 90, 0), new Vector3(0, 1, 0));
    expect(compose.x).toBeCloseTo(1, 6);
  });
});

describe("appliquerPose", () => {
  it("un point d'un asset posé dans Unity se retrouve retourné en Z dans Three.js", () => {
    const pose: Pose = {
      position: { x: 0.4, y: 0.35, z: 7 },
      rotation: euler(0, 180, 0).multiply(euler(70, 0, 0)),
      scale: { x: 0.7, y: 0.5, z: 2 },
    };
    const objet = new Object3D();
    appliquerPose(pose, objet);
    objet.updateMatrixWorld();

    for (const local of [new Vector3(1, 0, 0), new Vector3(0.2, -0.3, 0.9), new Vector3(-1, 2, 3)]) {
      // Dans Unity : position + rotation × (échelle × local).
      const unity = tourner(pose.rotation, local.clone().multiply(new Vector3(0.7, 0.5, 2))).add(
        new Vector3(0.4, 0.35, 7),
      );
      // Dans Three.js, l'asset a son point local retourné, et la scène aussi.
      const three = new Vector3(local.x, local.y, -local.z).applyMatrix4(objet.matrixWorld);
      expect(three.x).toBeCloseTo(unity.x, 5);
      expect(three.y).toBeCloseTo(unity.y, 5);
      expect(three.z).toBeCloseTo(-unity.z, 5);
    }
  });
});

describe("poserCamera", () => {
  it.each([16 / 9, 21 / 9, 4 / 3])("la caméra voit la scène comme HighwayFraming la projette (aspect %d)", (aspect) => {
    const pose = new HighwayFraming(DEFAULT_HIGHWAY_CONFIG).for(aspect);
    const camera = new PerspectiveCamera();
    poserCamera(pose, aspect, camera);
    camera.updateMatrixWorld();

    for (const unity of [
      { x: 0, y: 0, z: 0 },
      { x: 1.6, y: 0, z: 0 },
      { x: -1, y: 0, z: 20 },
      { x: 0.5, y: 0.35, z: 8 },
    ]) {
      const attendu = HighwayFraming.project(pose, aspect, unity);
      const ndc = new Vector3(unity.x, unity.y, -unity.z).project(camera);
      expect((ndc.x + 1) / 2).toBeCloseTo(attendu.x, 5);
      expect((ndc.y + 1) / 2).toBeCloseTo(attendu.y, 5);
    }
  });
});
