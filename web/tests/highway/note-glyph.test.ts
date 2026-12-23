// Une forme par geste (PRD M9 §2.2, #218), traduit de NoteGlyphTests : le joueur lit sur la Note
// ce qu'il doit faire.

import { describe, expect, it } from "vitest";
import type { WirePoint } from "../../src/highway/crossfade-track";
import {
  HighwayLayout,
  highwayItem,
  type HighwayItem,
  type HighwayItemKind,
} from "../../src/highway/highway-layout";
import * as NoteGlyph from "../../src/highway/note-glyph";
import type { ScratchDirection } from "../../src/highway/timeline";
import { arrondi, note, T } from "./aide";

const item = (kind: HighwayItemKind, zStart: number, zEnd: number, direction: ScratchDirection = "up") =>
  highwayItem(kind, 0, 0, zStart, zEnd, { lane: "green", direction });

describe("NoteGlyph", () => {
  it("chaque geste a sa forme", () => {
    expect(NoteGlyph.shape(item("tap", 3, 3))).toBe("puck");
    expect(NoteGlyph.shape(item("scratch", 3, 3, "up"))).toBe("chevron-forward");
    expect(NoteGlyph.shape(item("scratch", 3, 3, "down"))).toBe("chevron-back");
    expect(NoteGlyph.shape(item("scratch", 3, 3, "any"))).toBe("chevron-both");
    expect(NoteGlyph.shape(item("crossfade", 3, 3))).toBe("chevron-side");
    // Le code dessine un spike (la pointe des Fils) et une Zone.
    expect(NoteGlyph.shape(item("spike", 3, 3))).toBeNull();
    expect(NoteGlyph.shape(item("chord", 3, 3))).toBe("link");
    expect(NoteGlyph.shape(item("zone", 3, 8))).toBeNull();
  });

  it("une Note tenue a une traînée, en zigzag pour un scratch toutes directions", () => {
    expect(NoteGlyph.tail(item("tap", 3, 3))).toBe("none");
    expect(NoteGlyph.tail(item("tap", 3, 8))).toBe("straight");
    expect(NoteGlyph.tail(item("scratch", 3, 8, "any"))).toBe("zigzag");
    expect(NoteGlyph.tail(item("scratch", 3, 8, "down"))).toBe("straight");
    expect(NoteGlyph.tail(item("scratch", 3, 3, "any"))).toBe("none");
    // Les marqueurs de crossfade n'ont pas de traînée : c'est le fil qui montre la durée.
    expect(NoteGlyph.tail(item("crossfade", 3, 8))).toBe("none");
    expect(NoteGlyph.tail(item("zone", 3, 8))).toBe("none");
  });

  it("le zigzag alterne de part et d'autre de la Lane à pas régulier", () => {
    const points: WirePoint[] = [];

    NoteGlyph.zigzag(-1, 2, 6, points);

    // Pas de 1,25 et amplitude de 0,2 : il part du centre de la Lane et y revient.
    expect(points.map((p) => [p.z, arrondi(p.x)])).toEqual([
      [2, -1], [2.625, -0.8], [3.875, -1.2], [5.125, -0.8], [6, -1],
    ]);
  });

  it("un accord est relié par une barre de la première à la dernière Note", () => {
    const notes = [
      note("tap", 11 * T, 11 * T, { lane: "green" }),
      note("tap", 11 * T, 11 * T, { lane: "blue" }),
      note("scratch", 11 * T, 11 * T, { lane: "red", direction: "up" }),
      note("tap", 11 * T + T / 4, 11 * T + T / 4, { lane: "green" }),
      // Même instant, même Lane : pas un accord.
      note("tap", 11 * T + T / 2, 11 * T + T / 2, { lane: "red" }),
      note("crossfade", 11 * T + T / 2, 11 * T + T / 2, { target: "blue" }),
    ];
    const items: HighwayItem[] = [];

    new HighwayLayout().visible(notes, [], 10 * T, items);

    const accords = items.filter((i) => i.kind === "chord");
    expect(accords).toHaveLength(1);
    const accord = accords[0];
    expect(accord.index).toBe(0);
    // Une liaison n'appartient à aucune Lane.
    expect(accord.lane).toBe("all");
    expect(accord.zStart).toBeCloseTo(10, 5);
    // De la Lane la plus à gauche à la plus à droite.
    expect(accord.fromX).toBeCloseTo(-1, 5);
    expect(accord.x).toBeCloseTo(1, 5);
  });
});
