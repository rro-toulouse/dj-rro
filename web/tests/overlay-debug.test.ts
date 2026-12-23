// Lecture de l'overlay de debug par la mesure de performance (PRD M14, CA-5) : le texte de
// Debug.svelte, tel que Playwright le lit.

import { describe, expect, it } from "vitest";
import { lireOverlay } from "../e2e/overlay";

describe("lireOverlay", () => {
  it("lit p50, p99, frames au-delà de 16,7 ms, Engine Events jetés et étapes de qualité lâchées", () => {
    const texte = "frame p50 6.9 ms · p99 8.4 ms\n> 16,7 ms : 3 / 3601\nEngine Events jetés : 0\nQualité lâchée : 2 / 4";
    expect(lireOverlay(texte)).toEqual({ p50: 6.9, p99: 8.4, auDela: 3, frames: 3601, jetes: 0, baisses: 2 });
  });

  it("refuse un overlay sans mesure", () => {
    expect(() => lireOverlay("frame p50 – ms · p99 – ms\n> 16,7 ms : 0 / 0\nEngine Events jetés : 0\nQualité lâchée : 0 / 4")).toThrow(
      /illisible/,
    );
  });
});
