import { describe, expect, it } from "vitest";
import { Cadence } from "../../src/signal/cadence";

/** Le nombre de dessins en 10 s (600 frames), si chacun prend `cout` ms au GPU. */
function dessins(cout: number): number {
  const cadence = new Cadence();
  let fin = 0;
  let n = 0;
  for (let i = 0; i < 600; i++) {
    const t = (i * 1000) / 60;
    if (cadence.prete(t, t >= fin)) {
      n++;
      if (cadence.dessinee(t)) fin = t + cout;
    }
  }
  return n;
}

describe("Cadence", () => {
  it("dessine à chaque frame quand le GPU suit", () => {
    expect(dessins(5)).toBe(600);
    expect(dessins(30)).toBe(600);
  });

  it("espace ses dessins quand le rendu est lent", () => {
    for (const cout of [100, 400]) {
      // Un dessin à chaque frame en demanderait 600 ; ceux-ci tiennent dans les 10 s.
      expect(dessins(cout) * cout).toBeLessThan(10_000);
      expect(dessins(cout)).toBeGreaterThan(3);
    }
  });

  it("un rendu qui ne finit pas n'en lance pas d'autres", () => {
    expect(dessins(Infinity)).toBeLessThan(5);
  });
});
