// Repères posés sur les Fils (docs/art/notes.md N14, N16, #228), traduit de StemWirePiecesTests :
// les repères de crossfade freestyle sur le fil visé, et la forme des chevrons. Config par défaut :
// 1 s = 10 unités, Lanes à ±1, fil écarté à ±1,6.

import { describe, expect, it } from "vitest";
import { CrossfadeTrack } from "../../src/highway/crossfade-track";
import {
  HighwayLayout,
  highwayItem,
  type HighwayItem,
  type HighwayItemKind,
} from "../../src/highway/highway-layout";
import * as NoteGlyph from "../../src/highway/note-glyph";
import type { Note, Zone } from "../../src/highway/timeline";
import { crossfade, freestyle, T, zone } from "./aide";

const AFFICHEE = 10 * T;
const layout = new HighwayLayout();

function items(notes: Note[], zones: Zone[] = []): HighwayItem[] {
  const sortie: HighwayItem[] = [];
  layout.visible(notes, zones, AFFICHEE, sortie, new CrossfadeTrack(notes, zones));
  return sortie;
}

describe("StemWirePieces", () => {
  it("un repère freestyle est posé sur le fil visé", () => {
    const notes = [
      freestyle(10 * T + T / 2, 10 * T + T / 2, "green"),
      freestyle(11 * T, 11 * T + T / 2, "blue"),
    ];
    const zones = [zone("freestyle-crossfade", 10 * T, 12 * T, "red")];

    const reperes = items(notes, zones).filter((i) => i.kind === "freestyle");

    expect(reperes).toHaveLength(2);
    const green = reperes.find((r) => r.index === 0)!;
    expect(green.lane).toBe("green");
    expect(green.x).toBeCloseTo(-1, 5);
    expect(green.zStart).toBeCloseTo(5, 4);
    // Pointé vers la Lane visée : il part du centre.
    expect(green.fromX).toBe(0);
    const blue = reperes.find((r) => r.index === 1)!;
    expect(blue.lane).toBe("blue");
    expect(blue.x).toBeCloseTo(1, 5);
    expect([blue.zStart, blue.zEnd]).toEqual([10, 15]);
  });

  it("un repère freestyle suit le fil visé quand il est écarté", () => {
    const notes = [crossfade(10 * T + T / 4, "blue"), freestyle(11 * T, 11 * T, "blue")];

    const reperes = items(notes).filter((i) => i.kind === "freestyle");

    expect(reperes).toHaveLength(1);
    expect(reperes[0].x).toBeCloseTo(1.6, 5);
  });

  it("les chevrons du fil ont chacun leur forme", () => {
    const item = (kind: HighwayItemKind, zEnd = 3) => highwayItem(kind, 0, 1, 3, zEnd, { lane: "blue" });

    expect(NoteGlyph.shape(item("crossfade"))).toBe("chevron-side");
    expect(NoteGlyph.shape(item("spike"))).toBe("chevron-spike");
    expect(NoteGlyph.shape(item("freestyle"))).toBe("chevron-outline");
    expect(NoteGlyph.asset("chevron-side", "bar")).toBe("SM_Chevron");
    expect(NoteGlyph.asset("chevron-spike", "bar")).toBe("SM_ChevronSpike");
    expect(NoteGlyph.asset("chevron-outline", "bar")).toBe("SM_ChevronOutline");
    // Un repère tenu porte une traînée droite ; ponctuel, aucune.
    expect(NoteGlyph.tail(item("freestyle"))).toBe("none");
    expect(NoteGlyph.tail(item("freestyle", 8))).toBe("straight");
  });

});
