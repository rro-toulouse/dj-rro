// Forme des chevrons posés sur les Fils (docs/art/notes.md N5, N14, #228), traduit de
// StemWirePiecesTests.

import { describe, expect, it } from "vitest";
import { highwayItem, type HighwayItemKind } from "../../src/highway/highway-layout";
import * as NoteGlyph from "../../src/highway/note-glyph";

describe("StemWirePieces", () => {
  it("les chevrons du fil ont chacun leur forme", () => {
    const item = (kind: HighwayItemKind) => highwayItem(kind, 0, 1, 3, 3, { lane: "blue" });

    expect(NoteGlyph.shape(item("crossfade"))).toBe("chevron-side");
    expect(NoteGlyph.shape(item("spike"))).toBe("chevron-spike");
    expect(NoteGlyph.asset("chevron-side", "bar")).toBe("SM_Chevron");
    expect(NoteGlyph.asset("chevron-spike", "bar")).toBe("SM_ChevronSpike");
  });

});
