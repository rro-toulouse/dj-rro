// Pose et jeton de chaque élément du highway (PRD M14, ticket 3), portés de HighwayView (Unity,
// M8 et M9) : où poser l'asset, tourné et étiré comment, et de quelle couleur le peindre.

import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { DEFAULT_HIGHWAY_CONFIG, highwayItem } from "../../src/highway/highway-layout";
import { shape } from "../../src/highway/note-glyph";
import { Theme } from "../../src/highway/theme";
import { jetonElement, poseElement, poseSegment } from "../../src/scene/pose";
import { euler } from "../../src/scene/repere";

const config = DEFAULT_HIGHWAY_CONFIG;
const neon = Theme.NEON;

function memeRotation(a: Quaternion, b: Quaternion): void {
  // q et −q sont la même rotation.
  expect(Math.abs(a.dot(b))).toBeCloseTo(1, 6);
}

describe("poseElement", () => {
  it("pose un palet sur le highway, son pied à Y = 0, à la hauteur de sa forme", () => {
    const tap = highwayItem("tap", 0, -1, 4, 4, { lane: "green" });
    const pose = poseElement(tap, shape(tap), neon, config);
    expect(pose.position).toEqual({ x: -1, y: 0.1, z: 4 });
    expect(pose.scale).toEqual({ x: 1, y: 1, z: 1 });
    memeRotation(pose.rotation, new Quaternion());

    // En « Contraste élevé », le palet Blue est plus haut.
    const bleu = highwayItem("tap", 0, 1, 4, 4, { lane: "blue" });
    expect(poseElement(bleu, shape(bleu), Theme.HIGH_CONTRAST, config).position.y).toBeCloseTo(0.225, 6);
  });

  it("étire une plaque de Zone sur sa durée, à la largeur de sa forme", () => {
    const zone = highwayItem("zone", 0, 0, 2, 6, { lane: "all", zoneKind: "effect" });
    const pose = poseElement(zone, shape(zone), neon, config);
    expect(pose.position).toEqual({ x: 0, y: -0.02, z: 4 });
    // Une Zone `all` couvre les fils écartés : 2 × 1,6 + 0,8 = 4 unités, pour un asset de 0,8.
    expect(pose.scale.x).toBeCloseTo(5, 6);
    expect(pose.scale.z).toBe(4);
  });

  it("tend la barre d'un accord d'une Note à l'autre", () => {
    const accord = highwayItem("chord", 0, 1, 3, 3, { lane: "all", fromX: -1 });
    const pose = poseElement(accord, shape(accord), neon, config);
    expect(pose.position).toEqual({ x: 0, y: 0.05, z: 3 });
    expect(pose.scale).toEqual({ x: 2, y: 1, z: 1 });
  });

  it("couche un chevron de scratch vers le joueur, retourné pour un scratch vers le bas", () => {
    const haut = highwayItem("scratch", 0, 0, 5, 5, { lane: "red", direction: "up" });
    const bas = highwayItem("scratch", 0, 0, 5, 5, { lane: "red", direction: "down" });
    memeRotation(poseElement(haut, shape(haut), neon, config).rotation, euler(-35, 0, 0));
    const pose = poseElement(bas, shape(bas), neon, config);
    memeRotation(pose.rotation, euler(-35, 0, 0).multiply(euler(0, 180, 0)));
    expect(pose.position.y).toBe(0.15);
  });

  it("dresse le chevron d'un crossfade et le pointe vers sa cible", () => {
    const versBlue = highwayItem("crossfade", 0, 1.6, 5, 5, { fromX: 0 });
    const versGreen = highwayItem("crossfade", 0, -1.6, 5, 5, { fromX: 0 });
    const pose = poseElement(versBlue, shape(versBlue), neon, config);
    expect(pose.position).toEqual({ x: 1.6, y: 0.35, z: 5 });
    expect(pose.scale).toEqual({ x: 0.7, y: 0.7, z: 0.7 });
    // Les chevrons pointent vers leur −X local : un demi-tour pour aller à droite.
    memeRotation(pose.rotation, euler(0, 180, 0).multiply(euler(70, 0, 0)));
    memeRotation(poseElement(versGreen, shape(versGreen), neon, config).rotation, euler(70, 0, 0));
  });
});

describe("poseSegment", () => {
  it("étire un ruban unité de a à b, tourné dans leur direction", () => {
    const pose = poseSegment({ z: 0, x: 0 }, { z: 1, x: 1 }, -0.03);
    expect(pose.position).toEqual({ x: 0.5, y: -0.03, z: 0.5 });
    expect(pose.scale.z).toBeCloseTo(Math.SQRT2, 6);
    const bout = new Vector3(0, 0, 1).applyQuaternion(pose.rotation);
    expect(bout.x).toBeCloseTo(Math.SQRT1_2, 6);
    expect(bout.z).toBeCloseTo(Math.SQRT1_2, 6);
  });
});

describe("jetonElement", () => {
  it("peint une Note de sa Lane, un crossfade et un spike de leur marqueur", () => {
    expect(jetonElement(highwayItem("tap", 0, 0, 0, 0, { lane: "blue" }), neon, config)).toEqual({
      token: neon.blue,
      eclat: neon.noteGlow,
    });
    expect(jetonElement(highwayItem("crossfade", 0, 0, 0, 0), neon, config).token).toBe(neon.crossfade);
    expect(jetonElement(highwayItem("spike", 0, 0, 0, 0), neon, config).token).toBe(neon.spike);
    // Un repère freestyle prend le jeton de la Lane visée (N16).
    expect(jetonElement(highwayItem("freestyle", 0, 0, 0, 0, { lane: "green" }), neon, config).token).toBe(neon.green);
  });

  it("peint un accord d'Accent, plus discret, et une Zone du jeton de sa plaque", () => {
    expect(jetonElement(highwayItem("chord", 0, 0, 0, 0, { lane: "all" }), neon, config)).toEqual({
      token: neon.accent,
      eclat: neon.noteGlow * 0.6,
    });
    const centre = highwayItem("zone", 0, 0, 0, 1, { lane: "red", zoneKind: "forced-centre" });
    expect(jetonElement(centre, neon, config)).toEqual({ token: neon.crossfade, eclat: neon.zoneGlow });
    const effets = highwayItem("zone", 0, 0, 0, 1, { lane: "all", zoneKind: "effect" });
    expect(jetonElement(effets, neon, config).token).toBe(neon.accent);
  });
});
