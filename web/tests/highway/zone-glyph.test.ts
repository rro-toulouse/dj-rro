// Une Zone du Crossfader dit quel geste y faire par son icône (PRD M9 §2.3, #219, #230 ; fiches N9
// et N12 de docs/art/notes.md). Le code dessine le geste des Zones d'effets, de sample et de scratch
// (gestes-de-zone.ts).

import { describe, expect, it } from "vitest";
import * as ZoneGlyph from "../../src/highway/zone-glyph";

describe("ZoneGlyph", () => {
  it("seules les Zones du Crossfader ont une icône", () => {
    expect(ZoneGlyph.icon("freestyle-crossfade")).toBe("fader");
    expect(ZoneGlyph.icon("forced-centre")).toBe("centre");
    for (const kind of ["effect", "sample", "scratch", "euphoria"] as const) {
      expect(ZoneGlyph.icon(kind)).toBe("none");
    }
  });

  it("chaque icône a son asset", () => {
    expect(ZoneGlyph.iconAsset("fader")).toBe("SM_IconFader");
    expect(ZoneGlyph.iconAsset("centre")).toBe("SM_IconCentre");
    expect(ZoneGlyph.iconAsset("none")).toBeNull();
  });
});
