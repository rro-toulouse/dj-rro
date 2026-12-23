// Fil des Stems (PRD M9 §2.1, #217), traduit de StemWireTests : les Lanes Green et Blue suivent le
// Crossfader attendu. Config par défaut : 2 s visibles sur 20 unités (1 s = 10 unités), Lanes à
// ±1, décalage de crossfade 0,6 : un fil écarté est à ±1,6.

import { describe, expect, it } from "vitest";
import { CrossfadeTrack, type WirePoint } from "../../src/highway/crossfade-track";
import { HighwayLayout, type HighwayItem } from "../../src/highway/highway-layout";
import type { Lane, Note, Zone } from "../../src/highway/timeline";
import { arrondi, crossfade, note, spike, T, zone } from "./aide";

const AFFICHEE = 10 * T;
const layout = new HighwayLayout();

function fil(lane: Lane, notes: Note[], zones: Zone[] = []): [number, number][] {
  const piste = new CrossfadeTrack(notes, zones);
  const points: WirePoint[] = [];
  layout.wire(lane, piste, AFFICHEE, points);
  return points.map((p) => [arrondi(p.z), arrondi(p.x)]);
}

function seul(items: HighwayItem[], index: number): HighwayItem {
  const trouves = items.filter((i) => i.index === index && i.kind !== "chord");
  expect(trouves).toHaveLength(1);
  return trouves[0];
}

describe("StemWire", () => {
  it("sans crossfade les fils sont droits au centre", () => {
    expect(fil("green", [])).toEqual([[0, -1], [20, -1]]);
    expect(fil("blue", [])).toEqual([[0, 1], [20, 1]]);
  });

  it("un crossfade vers Green fait une marche vers l'extérieur sur le fil Green seulement", () => {
    const notes = [crossfade(11 * T, "green")];

    expect(fil("green", notes)).toEqual([[0, -1], [10, -1], [10, -1.6], [20, -1.6]]);
    expect(fil("blue", notes)).toEqual([[0, 1], [20, 1]]);
  });

  it("un crossfade passé avant la fenêtre fixe l'état du fil", () => {
    expect(fil("blue", [crossfade(5 * T, "blue")])).toEqual([[0, 1.6], [20, 1.6]]);
  });

  it("un passage direct d'un côté à l'autre rentre un fil et sort l'autre au même endroit", () => {
    const notes = [crossfade(10 * T + T / 2, "green"), crossfade(11 * T, "blue")];

    expect(fil("green", notes)).toEqual([[0, -1], [5, -1], [5, -1.6], [10, -1.6], [10, -1], [20, -1]]);
    expect(fil("blue", notes)).toEqual([[0, 1], [10, 1], [10, 1.6], [20, 1.6]]);
  });

  it("un spike depuis le centre fait une pointe aller-retour", () => {
    const notes = [spike(11 * T, 11 * T + T / 10, "green")];

    expect(fil("green", notes)).toEqual([[0, -1], [10, -1], [10.5, -1.6], [11, -1], [20, -1]]);
  });

  it("un spike centre depuis un côté fait une encoche vers l'intérieur", () => {
    const notes = [crossfade(10 * T + T / 2, "green"), spike(11 * T, 11 * T + T / 10, "centre")];

    expect(fil("green", notes)).toEqual([
      [0, -1], [5, -1], [5, -1.6], [10, -1.6], [10.5, -1], [11, -1.6], [20, -1.6],
    ]);
  });

  it("un spike sans durée garde une durée minimale lisible", () => {
    // 0,1 s minimum, soit une unité de profondeur.
    const notes = [spike(11 * T, 11 * T, "blue")];

    expect(fil("blue", notes)).toEqual([[0, 1], [10, 1], [10.5, 1.6], [11, 1], [20, 1]]);
  });

  it("une Zone de centre forcé ramène les fils au centre", () => {
    const notes = [crossfade(10 * T + T / 2, "green")];
    const zones = [zone("forced-centre", 11 * T, 11 * T + T / 2, "all")];

    expect(fil("green", notes, zones)).toEqual([
      [0, -1], [5, -1], [5, -1.6], [10, -1.6], [10, -1], [15, -1], [15, -1.6], [20, -1.6],
    ]);
  });

  it("un spike à cheval sur la ligne de frappe est coupé à la ligne", () => {
    const notes = [spike(AFFICHEE - T / 20, AFFICHEE + T / 20, "green")];

    expect(fil("green", notes)).toEqual([[0, -1.6], [0.5, -1], [20, -1]]);
  });

  it("les cibles et le marqueur du Crossfader sont sur les fils écartés", () => {
    expect(layout.targetX("green")).toBeCloseTo(-1.6, 5);
    expect(layout.targetX("centre")).toBe(0);
    expect(layout.targetX("blue")).toBeCloseTo(1.6, 5);
    expect(layout.crossfaderX(-1)).toBeCloseTo(-1.6, 5);
    expect(layout.crossfaderX(0)).toBeCloseTo(0, 5);
    expect(layout.crossfaderX(1)).toBeCloseTo(1.6, 5);
  });

  it("les Notes Green et Blue suivent leur fil et pas la Red", () => {
    const notes = [
      crossfade(11 * T, "green"),
      note("tap", 11 * T + T / 4, 11 * T + T / 4, { lane: "green" }),
      note("scratch", 11 * T + T / 4, 11 * T + T / 4, { lane: "blue" }),
      note("tap", 11 * T + T / 4, 11 * T + T / 4, { lane: "red" }),
      note("tap", 10 * T + T / 2, 10 * T + T / 2, { lane: "green" }),
    ];
    const piste = new CrossfadeTrack(notes, []);
    const items: HighwayItem[] = [];

    layout.visible(notes, [], AFFICHEE, items, piste);

    expect(seul(items, 1).x).toBeCloseTo(-1.6, 5);
    expect(seul(items, 2).x).toBeCloseTo(1, 5);
    expect(seul(items, 3).x).toBeCloseTo(0, 5);
    // Avant le crossfade, le fil Green est encore à sa place.
    expect(seul(items, 4).x).toBeCloseTo(-1, 5);
    expect(layout.laneX("green", piste, 10 * T)).toBeCloseTo(-1, 5);
    expect(layout.laneX("green", piste, 12 * T)).toBeCloseTo(-1.6, 5);
  });

  it("un crossfade vers le centre, déjà attendu au centre, n'est pas dessiné", () => {
    const notes = [
      crossfade(10 * T + T / 4, "centre"),
      crossfade(10 * T + T / 2, "blue"),
      // Une répétition côté Blue garde son chevron, sur le fil Blue.
      crossfade(11 * T, "blue"),
      crossfade(11 * T + T / 4, "centre"),
      crossfade(11 * T + T / 2, "centre"),
    ];
    const items: HighwayItem[] = [];

    layout.visible(notes, [], AFFICHEE, items, new CrossfadeTrack(notes, []));

    expect(items.map((i) => i.index)).toEqual([1, 2, 3]);
  });

  it("à la sortie d'un centre forcé, le crossfade vers le centre n'est pas dessiné", () => {
    // Le début d'un Chart généré facile : le centre forcé couvre la sortie vers Blue, que le Judge
    // ne donne pas parmi les Notes jouables.
    const notes = [crossfade(11 * T, "centre")];
    const zones = [zone("forced-centre", 10 * T + T / 2, 11 * T, "red")];
    const items: HighwayItem[] = [];

    layout.visible(notes, zones, AFFICHEE, items, new CrossfadeTrack(notes, zones));

    expect(items.filter((i) => i.kind === "crossfade")).toEqual([]);
  });

  it("un crossfade et un spike disent d'où part le geste", () => {
    const notes = [crossfade(10 * T + T / 2, "green"), spike(11 * T, 11 * T + T / 10, "blue")];
    const piste = new CrossfadeTrack(notes, []);
    const items: HighwayItem[] = [];

    layout.visible(notes, [], AFFICHEE, items, piste);

    const crossfades = items.filter((i) => i.kind === "crossfade");
    expect(crossfades).toHaveLength(1);
    expect(crossfades[0].fromX).toBeCloseTo(0, 5);
    expect(crossfades[0].x).toBeCloseTo(-1.6, 5);
    const spikes = items.filter((i) => i.kind === "spike");
    expect(spikes).toHaveLength(1);
    expect(spikes[0].fromX).toBeCloseTo(-1.6, 5);
    expect(spikes[0].x).toBeCloseTo(1.6, 5);
  });

  it("une Zone Green est coupée là où son fil fait une marche", () => {
    const notes = [crossfade(11 * T, "green")];
    const zones = [zone("scratch", 10 * T + T / 2, 11 * T + T / 2, "green")];
    const piste = new CrossfadeTrack(notes, zones);
    const items: HighwayItem[] = [];

    layout.visible(notes, zones, AFFICHEE, items, piste);

    const morceaux = items.filter((i) => i.kind === "zone");
    expect(morceaux).toHaveLength(2);
    expect([morceaux[0].x, morceaux[0].zStart, morceaux[0].zEnd]).toEqual([-1, 5, 10]);
    expect(morceaux[1].x).toBeCloseTo(-1.6, 5);
    expect([morceaux[1].zStart, morceaux[1].zEnd]).toEqual([10, 15]);
    expect(morceaux.every((m) => m.index === 0)).toBe(true);
  });
});
