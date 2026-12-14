// Pièces du fil des Stems (docs/art/notes.md N5, N14, N16, #228), traduit de StemWirePiecesTests :
// un nœud à chaque angle de marche et à chaque pointe de spike, et les repères de crossfade
// freestyle posés sur le fil visé. Config par défaut : 1 s = 10 unités, Lanes à ±1, fil écarté à ±1,6.

import { describe, expect, it } from "vitest";
import { CrossfadeTrack, type WireJoint, type WirePoint } from "../../src/highway/crossfade-track";
import {
  HighwayLayout,
  highwayItem,
  type HighwayItem,
  type HighwayItemKind,
} from "../../src/highway/highway-layout";
import * as NoteGlyph from "../../src/highway/note-glyph";
import type { Lane, Note, Zone } from "../../src/highway/timeline";
import { arrondi, crossfade, freestyle, spike, T, zone } from "./aide";

const AFFICHEE = 10 * T;
const layout = new HighwayLayout();

function noeuds(lane: Lane, ...notes: Note[]): [number, number, boolean][] {
  const piste = new CrossfadeTrack(notes, []);
  const fil: WirePoint[] = [];
  layout.wire(lane, piste, AFFICHEE, fil);
  const joints: WireJoint[] = [];
  HighwayLayout.wireJoints(fil, joints);
  return joints.map((n) => [arrondi(n.z), arrondi(n.x), n.isSpike]);
}

function items(notes: Note[], zones: Zone[] = []): HighwayItem[] {
  const sortie: HighwayItem[] = [];
  layout.visible(notes, zones, AFFICHEE, sortie, new CrossfadeTrack(notes, zones));
  return sortie;
}

describe("StemWirePieces", () => {
  it("un fil droit n'a aucun nœud", () => {
    expect(noeuds("green")).toEqual([]);
  });

  it("une marche a un nœud à chacun de ses deux angles", () => {
    expect(noeuds("green", crossfade(11 * T, "green"))).toEqual([
      [10, -1, false],
      [10, -1.6, false],
    ]);
  });

  it("un spike a un nœud de pointe et aucun au pied", () => {
    // Le fil part en biais à 10 et revient à 11 : les pieds ne sont pas des angles de marche, ils
    // restent sans nœud ; la pointe en porte un, au jeton Spike.
    expect(noeuds("green", spike(11 * T, 11 * T + T / 10, "green"))).toEqual([[10.5, -1.6, true]]);
  });

  it("une encoche de spike centre a un nœud de pointe vers l'intérieur", () => {
    const n = noeuds("green", crossfade(10 * T + T / 2, "green"), spike(11 * T, 11 * T + T / 10, "centre"));

    expect(n.filter(([, , pointe]) => pointe)).toEqual([[10.5, -1, true]]);
    // Les deux angles de la marche vers Green.
    expect(n.filter(([z, , pointe]) => !pointe && z === 5)).toHaveLength(2);
    expect(n).toHaveLength(3);
  });

  it("les bouts du fil n'ont pas de nœud", () => {
    // Une pointe coupée par la ligne de frappe : son sommet est le bout du fil.
    const n = noeuds("green", spike(AFFICHEE - T / 20, AFFICHEE + T / 20, "green"));

    expect(n.filter(([z]) => z <= 0 || z >= 20)).toEqual([]);
  });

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

  it("les pièces du fil ont leurs assets", () => {
    expect(NoteGlyph.WIRE_ASSETS).toEqual({ segment: "SM_WireSegment", joint: "SM_WireJoint" });
  });
});
