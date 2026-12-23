// L'enveloppe d'un Stem (ADR 0022), calculée au chargement du Mix, lue à la position de son Deck.

import { describe, expect, it } from "vitest";
import { Enveloppe, PLEIN } from "../../src/signal/enveloppe";

const T = 48_000;

/** Une seconde de silence, puis une seconde d'un sinus de niveau efficace PLEIN / 2, puis le silence. */
function signal(): Float32Array {
  const s = new Float32Array(3 * T);
  const crete = (PLEIN / 2) * Math.SQRT2;
  for (let i = T; i < 2 * T; i++) {
    s[i] = crete * Math.sin((2 * Math.PI * 1000 * i) / T);
  }
  return s;
}

describe("Enveloppe", () => {
  it("donne le niveau efficace d'un signal connu, de 0 à 1", () => {
    const e = Enveloppe.calculer([signal(), signal()]);
    expect(e.lire(0.5 * T)).toBe(0);
    expect(e.lire(1.5 * T)).toBeCloseTo(0.5, 2);
    expect(Enveloppe.calculer([new Float32Array(T).fill(1)]).lire(T / 2)).toBe(1);
  });

  it("retombe doucement après le son", () => {
    const e = Enveloppe.calculer([signal()]);
    expect(e.lire(2.1 * T)).toBeCloseTo(0.5 * Math.exp(-0.35), 1);
    expect(e.lire(2.9 * T)).toBeLessThan(0.05);
  });

  it("est nulle hors du Stem : Pre-roll et après la fin", () => {
    const e = Enveloppe.calculer([new Float32Array(T).fill(1)]);
    expect(e.lire(-1)).toBe(0);
    expect(e.lire(T + 1000)).toBe(0);
  });

  it("interpole entre deux mesures", () => {
    const e = new Enveloppe(Float32Array.from([0, 1]), 100);
    expect(e.lire(100)).toBeCloseTo(0.5);
  });
});
