// Une Zone de centre forcé dit quel geste y faire par son icône (PRD M9 §2.3, #219, #230 ; fiche N12
// de docs/art/notes.md). Le code dessine le geste des autres (gestes-de-zone.ts, ligne-ideale.ts).

import { describe, expect, it } from "vitest";
import * as ZoneGlyph from "../../src/highway/zone-glyph";

describe("ZoneGlyph", () => {
  it("seule une Zone de centre forcé a une icône", () => {
    expect(ZoneGlyph.icon("forced-centre")).toBe("centre");
    for (const kind of ["effect", "sample", "scratch", "euphoria", "freestyle-crossfade"] as const) {
      expect(ZoneGlyph.icon(kind)).toBe("none");
    }
  });

  it("chaque icône a son asset", () => {
    expect(ZoneGlyph.iconAsset("centre")).toBe("SM_IconCentre");
    expect(ZoneGlyph.iconAsset("none")).toBeNull();
  });
});
