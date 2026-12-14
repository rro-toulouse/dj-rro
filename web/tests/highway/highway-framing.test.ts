// Cadrage de la caméra de jeu (PRD M8, #186, CA-2), traduit de HighwayFramingTests : le highway est
// centré et entier en 16:9, 21:9 et 32:9 (et en 4:3). Au-delà du 16:9, le champ vertical reste le
// même : le highway garde sa taille et le décor s'élargit. La ligne de frappe laisse en bas une bande
// pour la platine.

import { describe, expect, it } from "vitest";
import { HighwayFraming, type Vec2 } from "../../src/highway/highway-framing";
import { HighwayLayout } from "../../src/highway/highway-layout";

const FORMATS = [4 / 3, 16 / 9, 3440 / 1440, 5120 / 1440];
const config = new HighwayLayout().config;

// Demi-largeur de la ligne de frappe (3,2 m pour trois Lanes espacées de 1 m).
const DEMI_LARGEUR = 1.6;

function ecran(aspect: number, x: number, z: number): Vec2 {
  const cadrage = new HighwayFraming(config);
  return HighwayFraming.project(cadrage.for(aspect), aspect, { x, y: 0, z });
}

describe("HighwayFraming", () => {
  it.each(FORMATS)("le highway est entier et centré (%f)", (aspect) => {
    for (const z of [0, config.length]) {
      for (const x of [-DEMI_LARGEUR, DEMI_LARGEUR]) {
        const p = ecran(aspect, x, z);
        expect(p.x, `x=${x}, z=${z} : horizontal`).toBeGreaterThanOrEqual(0.05);
        expect(p.x, `x=${x}, z=${z} : horizontal`).toBeLessThanOrEqual(0.95);
        expect(p.y, `x=${x}, z=${z} : vertical`).toBeGreaterThanOrEqual(0.05);
        expect(p.y, `x=${x}, z=${z} : vertical`).toBeLessThanOrEqual(0.95);
      }
    }
    expect(ecran(aspect, 0, 0).x, "centre de la ligne de frappe").toBeCloseTo(0.5, 4);
    expect(ecran(aspect, 0, config.length).x, "centre du bout du highway").toBeCloseTo(0.5, 4);
  });

  it.each(FORMATS)("la ligne de frappe laisse une bande pour la platine (%f)", (aspect) => {
    const y = ecran(aspect, 0, 0).y;
    expect(y).toBeGreaterThanOrEqual(0.15);
    expect(y).toBeLessThanOrEqual(0.35);
  });

  it("au-delà du 16:9 le highway garde sa taille et le décor s'élargit", () => {
    const cadrage = new HighwayFraming(config);
    const reference = cadrage.for(16 / 9);
    for (const aspect of [3440 / 1440, 5120 / 1440]) {
      expect(cadrage.for(aspect).verticalFovDegrees).toBeCloseTo(reference.verticalFovDegrees, 4);
      expect(ecran(aspect, 0, 0).y).toBeCloseTo(ecran(16 / 9, 0, 0).y, 4);
      // Même largeur en mètres, plus d'écran autour : une part plus petite de l'image.
      expect(ecran(aspect, DEMI_LARGEUR, 0).x).toBeLessThan(ecran(16 / 9, DEMI_LARGEUR, 0).x);
    }
  });

  it("en deçà du 16:9 le champ s'ouvre pour garder la largeur", () => {
    const cadrage = new HighwayFraming(config);
    expect(cadrage.for(4 / 3).verticalFovDegrees).toBeGreaterThan(cadrage.for(16 / 9).verticalFovDegrees);
    expect(ecran(4 / 3, DEMI_LARGEUR, 0).x).toBeCloseTo(ecran(16 / 9, DEMI_LARGEUR, 0).x, 4);
  });

  it("un rapport d'aspect nul ou négatif est refusé", () => {
    const cadrage = new HighwayFraming(config);
    expect(() => cadrage.for(0)).toThrow();
    expect(() => cadrage.for(Number.NaN)).toThrow();
  });
});
