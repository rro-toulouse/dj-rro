// Une Zone dit quel geste y faire (PRD M9 §2.3, #219), traduit de ZoneGlyphTests.

import { describe, expect, it } from "vitest";
import { Theme } from "../../src/highway/theme";
import * as ZoneGlyph from "../../src/highway/zone-glyph";

describe("ZoneGlyph", () => {
  it("les Zones d'effets et de sample ont une icône", () => {
    expect(ZoneGlyph.icon("effect")).toBe("dial");
    expect(ZoneGlyph.icon("sample")).toBe("pad");
    expect(ZoneGlyph.icon("scratch")).toBe("none");
    expect(ZoneGlyph.icon("euphoria")).toBe("none");
  });

  // Fiches N9 et N12 de docs/art/notes.md (#230) : le Crossfader libre ou tenu au centre.
  it("les Zones du Crossfader ont une icône", () => {
    expect(ZoneGlyph.icon("freestyle-crossfade")).toBe("fader");
    expect(ZoneGlyph.icon("forced-centre")).toBe("centre");
  });

  it("chaque icône a son asset", () => {
    expect(ZoneGlyph.iconAsset("dial")).toBe("SM_IconDial");
    expect(ZoneGlyph.iconAsset("pad")).toBe("SM_IconPad");
    expect(ZoneGlyph.iconAsset("fader")).toBe("SM_IconFader");
    expect(ZoneGlyph.iconAsset("centre")).toBe("SM_IconCentre");
    expect(ZoneGlyph.iconAsset("none")).toBeNull();
  });

  // Jeton des arêtes de l'icône (§1.2) : la Lane de la Zone, Accent pour des effets sur toutes les
  // Lanes (N11), Crossfade pour les Zones du Crossfader (N9, N12).
  it("l'icône prend le jeton de sa fiche", () => {
    const theme = Theme.DEFAULT;
    expect(ZoneGlyph.iconToken("effect", "blue", theme)).toBe(theme.blue);
    expect(ZoneGlyph.iconToken("sample", "red", theme)).toBe(theme.red);
    expect(ZoneGlyph.iconToken("effect", "all", theme)).toBe(theme.accent);
    expect(ZoneGlyph.iconToken("freestyle-crossfade", "red", theme)).toBe(theme.crossfade);
    expect(ZoneGlyph.iconToken("forced-centre", "red", theme)).toBe(theme.crossfade);
  });

  it("seule une Scratch Zone est rayée", () => {
    expect(ZoneGlyph.striped("scratch")).toBe(true);
    expect(ZoneGlyph.striped("effect")).toBe(false);
    expect(ZoneGlyph.striped("sample")).toBe(false);
  });

  it("les rayures sont régulières et restent dans la Zone", () => {
    const rayures: number[] = [];

    // Pas de 0,6, à 0,3 au moins des bords.
    ZoneGlyph.stripes(2, 4, rayures);
    expect(rayures).toEqual([2.3, 2.9, 3.5]);

    // Une Zone trop courte garde une rayure, au milieu.
    ZoneGlyph.stripes(2, 2.4, rayures);
    expect(rayures).toEqual([2.2]);
  });
});
