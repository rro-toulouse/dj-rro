import { describe, expect, it } from "vitest";
import { POINTS } from "../../src/signal/ondes";
import { courbeEnPoints } from "../../src/signal/scene-signal";

describe("courbeEnPoints", () => {
  it("ramène la montée du score entre 0 et 1, du début à la fin", () => {
    const p = courbeEnPoints([0, 100, 100, 400]);
    expect([p[0], p[POINTS - 1]]).toEqual([0, 1]);
    expect(p[Math.round(POINTS / 2)]).toBeCloseTo(0.25);
  });

  it("reste plate sans score", () => {
    expect(Math.max(...courbeEnPoints([]), ...courbeEnPoints([0, 0]))).toBe(0);
  });
});
