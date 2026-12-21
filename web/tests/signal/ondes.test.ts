// Les ondes du Signal : le son d'un Stem devient une ligne stable à l'écran (calée sur un passage par
// zéro) et un niveau qui monte vite et redescend doucement.

import { describe, expect, it } from "vitest";
import { OndesDuSignal, POINTS } from "../../src/signal/ondes";

const TAILLE = 2048;
const sinus = (amplitude: number, phase: number) =>
  Float32Array.from({ length: TAILLE }, (_, i) => amplitude * Math.sin((2 * Math.PI * i) / 200 + phase));
const muet = new Float32Array(TAILLE);
const DT = 1 / 60;

describe("OndesDuSignal", () => {
  it("reste plat et à zéro sans son", () => {
    const o = new OndesDuSignal();
    o.maj([muet, muet, muet], DT);
    expect(Math.max(...o.points)).toBe(0);
    expect([...o.niveaux]).toEqual([0, 0, 0]);
  });

  it("chaque Lane suit son propre Stem", () => {
    const o = new OndesDuSignal();
    for (let i = 0; i < 30; i++) o.maj([sinus(0.5, 0), muet, sinus(0.1, 0)], DT);
    expect(o.niveaux[0]).toBeGreaterThan(o.niveaux[2]);
    expect(o.niveaux[2]).toBeGreaterThan(0);
    expect(o.niveaux[1]).toBe(0);
    expect(Math.max(...o.points.subarray(0, POINTS))).toBeGreaterThan(0.3);
    expect(Math.max(...o.points.subarray(POINTS, 2 * POINTS))).toBe(0);
  });

  it("cale l'onde sur un passage par zéro : deux phases donnent la même ligne", () => {
    const [a, b] = [new OndesDuSignal(), new OndesDuSignal()];
    for (let i = 0; i < 60; i++) {
      a.maj([sinus(0.5, 0), muet, muet], DT);
      b.maj([sinus(0.5, 2), muet, muet], DT);
    }
    for (let i = 0; i < POINTS; i++) expect(Math.abs(a.points[i] - b.points[i])).toBeLessThan(0.05);
  });

  it("le niveau monte plus vite qu'il ne redescend, et reste borné à 1", () => {
    const o = new OndesDuSignal();
    o.maj([sinus(1, 0), muet, muet], 0.05);
    const monte = o.niveaux[0];
    for (let i = 0; i < 100; i++) o.maj([sinus(1, 0), muet, muet], 0.05);
    const haut = o.niveaux[0];
    expect(haut).toBeLessThanOrEqual(1);
    o.maj([muet, muet, muet], 0.05);
    expect(haut - o.niveaux[0]).toBeLessThan(monte);
  });
});
