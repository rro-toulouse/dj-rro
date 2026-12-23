// L'ouverture et la fermeture du filtre de l'Euphoria, et la montée de la teinte du Rewind.

import { describe, expect, it } from "vitest";
import { Rampe, rayonDeLAnneau } from "../../src/scene/euphorie";

describe("Rampe", () => {
  it("part de l'état de la première frame, sans transition : un instant figé est déjà ouvert", () => {
    expect(new Rampe(0.75, 0.55).avancer(true, 12)).toBe(1);
    expect(new Rampe(0.75, 0.55).avancer(false, 12)).toBe(0);
  });

  it("s'ouvre en moins d'une seconde, puis se referme", () => {
    const rampe = new Rampe(0.75, 0.55);
    rampe.avancer(false, 10);
    const ouvrant = rampe.avancer(true, 10.3);
    expect(ouvrant).toBeGreaterThan(0);
    expect(ouvrant).toBeLessThan(1);
    expect(rampe.avancer(true, 10.9)).toBe(1);
    const fermant = rampe.avancer(false, 11.1);
    expect(fermant).toBeGreaterThan(0);
    expect(fermant).toBeLessThan(1);
    expect(rampe.avancer(false, 11.6)).toBe(0);
  });

  it("ne bouge pas quand le temps est figé", () => {
    const rampe = new Rampe(0.75, 0.55);
    rampe.avancer(false, 10);
    expect(rampe.avancer(true, 10)).toBe(0);
  });
});

describe("Anneau", () => {
  it("part de la ligne de frappe et couvre l'écran une fois ouvert", () => {
    expect(rayonDeLAnneau(0)).toBe(0);
    expect(rayonDeLAnneau(0.3)).toBeLessThan(0.8);
    // En parts de la hauteur : un écran 21:9 mesure moins de 1,7 de la ligne de frappe au coin.
    expect(rayonDeLAnneau(1)).toBeGreaterThan(1.9);
  });
});
