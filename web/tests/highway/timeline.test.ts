// Timeline minimale du highway (PRD M14, ticket 1) : lue depuis une Timeline de test en JSON, en
// attendant celle de rro-page (PRD M13, #268).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CrossfadeTrack, type WirePoint } from "../../src/highway/crossfade-track";
import * as EuphoriaGlyph from "../../src/highway/euphoria-glyph";
import { HighwayLayout, type HighwayItem } from "../../src/highway/highway-layout";
import { isHeld, lireTimeline } from "../../src/highway/timeline";
import { T } from "./aide";

const DEMO = JSON.parse(readFileSync(new URL("./timelines/demo.json", import.meta.url), "utf8")) as unknown;

describe("Timeline", () => {
  it("se lit depuis le JSON, avec les valeurs par défaut des champs sans objet", () => {
    const timeline = lireTimeline(DEMO);

    expect(timeline.notes).toHaveLength(7);
    expect(timeline.zones).toHaveLength(3);
    // Sans `end`, une Note est ponctuelle.
    expect(timeline.notes[0]).toEqual({
      kind: "tap",
      startFrames: 480_000,
      endFrames: 480_000,
      lane: "green",
      direction: "up",
      target: "centre",
    });
    expect(timeline.notes[3]).toMatchObject({ kind: "scratch", lane: "red", direction: "any", endFrames: 540_000 });
    expect(timeline.notes[4]).toMatchObject({ kind: "crossfade", target: "green" });
    expect(timeline.zones[2]).toEqual({
      kind: "freestyle-crossfade",
      startFrames: 552_000,
      endFrames: 574_000,
      lane: "red",
    });
    expect(isHeld(timeline.notes[3])).toBe(true);
    expect(isHeld(timeline.notes[0])).toBe(false);
  });

  it("garde l'ordre des Notes : leurs index sont ceux du Judge", () => {
    const timeline = lireTimeline({
      notes: [
        { kind: "tap", start: 2, lane: "red" },
        { kind: "tap", start: 1, lane: "red" },
      ],
      zones: [],
    });

    expect(timeline.notes.map((n) => n.startFrames)).toEqual([2, 1]);
  });

  it.each([
    [{ zones: [] }, /notes/],
    [{ notes: [{ kind: "hold", start: 0 }], zones: [] }, /notes\[0\]\.kind/],
    [{ notes: [{ kind: "tap", start: 0 }], zones: [] }, /notes\[0\]\.lane/],
    [{ notes: [{ kind: "tap", start: 0, lane: "all" }], zones: [] }, /notes\[0\]\.lane/],
    [{ notes: [{ kind: "scratch", start: 0, lane: "red" }], zones: [] }, /notes\[0\]\.direction/],
    [{ notes: [{ kind: "crossfade", start: 0 }], zones: [] }, /notes\[0\]\.target/],
    [{ notes: [{ kind: "tap", start: "0", lane: "red" }], zones: [] }, /notes\[0\]\.start/],
    [{ notes: [{ kind: "tap", start: 10, end: 5, lane: "red" }], zones: [] }, /notes\[0\]\.end/],
    [{ notes: [], zones: [{ kind: "scratch", start: 0, end: 10 }] }, /zones\[0\]\.lane/],
    [{ notes: [], zones: [{ kind: "scratch", start: 0, lane: "red" }] }, /zones\[0\]\.end/],
  ])("refuse une Timeline mal formée (%j)", (json, message) => {
    expect(() => lireTimeline(json)).toThrow(message);
  });

  it("alimente le highway de bout en bout", () => {
    const { notes, zones } = lireTimeline(DEMO);
    const layout = new HighwayLayout();
    const piste = new CrossfadeTrack(notes, zones);
    const items: HighwayItem[] = [];

    layout.visible(notes, zones, 10 * T, items, piste);

    // Les 6 Notes hors repère freestyle, que dessine la ligne idéale, l'accord Green-Blue de 10,5 s, et les 3 Zones (aucune coupée par une marche).
    expect(items.filter((i) => i.kind !== "zone" && i.kind !== "chord")).toHaveLength(6);
    expect(items.filter((i) => i.kind === "chord").map((i) => i.index)).toEqual([1]);
    expect(items.filter((i) => i.kind === "zone").map((i) => i.index)).toEqual([0, 1, 2]);
    // Le crossfade de 11 s écarte le fil Green.
    const fil: WirePoint[] = [];
    layout.wire("green", piste, 10 * T, fil);
    expect(fil.map((p) => p.x)).toContain(-1.6);
    const euphoria: EuphoriaGlyph.EuphoriaPiece[] = [];
    EuphoriaGlyph.pieces(layout, zones, 10 * T, euphoria);
    expect(euphoria.map((p) => p.part).sort()).toEqual(["gate", "gate-low", "rail", "rail"]);
  });
});
