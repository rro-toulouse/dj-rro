// Ce que le jeu lâche quand les frames durent trop (ADR 0022).

import { describe, expect, it } from "vitest";
import { Qualite } from "../src/art/qualite";

/** Le nombre de baisses annoncées sur `n` frames de `ms`. */
function jouer(q: Qualite, n: number, ms: number): number {
  let baisses = 0;
  for (let i = 0; i < n; i++) {
    baisses += q.mesurer(ms) ? 1 : 0;
  }
  return baisses;
}

describe("Qualite", () => {
  it("garde la pleine résolution à 60 images par seconde", () => {
    const q = new Qualite();
    expect(jouer(q, 600, 16.7)).toBe(0);
    expect(q.echelle).toBe(1);
  });

  it("lâche la rémanence en premier, puis la résolution du bloom, sans remonter", () => {
    const q = new Qualite();
    expect([q.remanence, q.echelle]).toEqual([true, 1]);
    expect(jouer(q, 60, 30)).toBe(1);
    expect([q.remanence, q.echelle]).toEqual([false, 1]);
    expect(jouer(q, 60, 30)).toBe(1);
    expect(q.echelle).toBe(0.5);
    expect(jouer(q, 60, 30)).toBe(1);
    expect(q.echelle).toBe(0.25);
    jouer(q, 600, 16);
    expect([q.remanence, q.echelle]).toEqual([false, 0.25]);
  });

  it("lâche le Signal en dernier, après la résolution du bloom", () => {
    const q = new Qualite();
    jouer(q, 180, 30);
    expect([q.echelle, q.signal]).toEqual([0.25, true]);
    expect(jouer(q, 60, 30)).toBe(1);
    expect([q.echelle, q.signal]).toEqual([0.25, false]);
    expect(jouer(q, 600, 30)).toBe(0);
  });

  it("ignore quelques à-coups et les intervalles d'un onglet caché", () => {
    const q = new Qualite();
    for (let i = 0; i < 600; i++) {
      q.mesurer(i % 10 === 0 ? 40 : 16);
      q.mesurer(1000);
    }
    expect(q.echelle).toBe(1);
  });
});
