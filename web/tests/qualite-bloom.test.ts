// La résolution du bloom quand les frames durent trop (ADR 0022).

import { describe, expect, it } from "vitest";
import { QualiteBloom } from "../src/art/qualite-bloom";

/** Le nombre de baisses annoncées sur `n` frames de `ms`. */
function jouer(q: QualiteBloom, n: number, ms: number): number {
  let baisses = 0;
  for (let i = 0; i < n; i++) {
    baisses += q.mesurer(ms) ? 1 : 0;
  }
  return baisses;
}

describe("QualiteBloom", () => {
  it("garde la pleine résolution à 60 images par seconde", () => {
    const q = new QualiteBloom();
    expect(jouer(q, 600, 16.7)).toBe(0);
    expect(q.echelle).toBe(1);
  });

  it("baisse par paliers quand les frames durent trop, sans remonter", () => {
    const q = new QualiteBloom();
    expect(jouer(q, 60, 30)).toBe(1);
    expect(q.echelle).toBe(0.5);
    expect(jouer(q, 600, 30)).toBe(1);
    expect(q.echelle).toBe(0.25);
    jouer(q, 600, 16);
    expect(q.echelle).toBe(0.25);
  });

  it("ignore quelques à-coups et les intervalles d'un onglet caché", () => {
    const q = new QualiteBloom();
    for (let i = 0; i < 600; i++) {
      q.mesurer(i % 10 === 0 ? 40 : 16);
      q.mesurer(1000);
    }
    expect(q.echelle).toBe(1);
  });
});
