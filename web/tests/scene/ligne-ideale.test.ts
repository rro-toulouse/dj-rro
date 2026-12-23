// Zone de crossfade freestyle (docs/art/notes.md N9 et N16) : deux rails aux butées du Crossfader, et
// une ligne en pointillé qui passe par les positions que suggèrent les repères.

import { describe, expect, it } from "vitest";
import { CrossfadeTrack } from "../../src/highway/crossfade-track";
import { Theme } from "../../src/highway/theme";
import type { Note, Zone } from "../../src/highway/timeline";
import { crossfaderIdeal } from "../../src/scene/ligne-ideale";
import { PlanHighway } from "../../src/scene/plan-highway";
import { Z_RAIL, type RoleTrait, type Trait } from "../../src/scene/traits";
import { crossfade, freestyle, T, zone } from "../highway/aide";

const neon = Theme.NEON;
const LIBRE = zone("freestyle-crossfade", 10 * T, 14 * T, "red");

const plan = (notes: Note[], position: number, zones: Zone[] = [LIBRE]) => new PlanHighway(notes, zones, neon).composer(position, 0, 0, null, 0);
const role = (traits: readonly Trait[], r: RoleTrait) => traits.filter((t) => t.role === r);
const ideal = (notes: Note[], seconde: number, zones: Zone[] = [LIBRE]) => crossfaderIdeal(zones, notes, new CrossfadeTrack(notes, zones), seconde * T);
/** Les tirets de la ligne qui vont vers l'horizon, à la profondeur `z` près. */
const abscisses = (traits: readonly Trait[], de: number, a: number) =>
  new Set(role(traits, "ideal").filter((t) => t.a.z > de && t.b.z < a && t.b.z - t.a.z > 0.01).map((t) => Math.round(t.a.x * 100) / 100));

describe("position idéale du Crossfader", () => {
  it("va où envoie un repère et y reste jusqu'au suivant", () => {
    const notes = [freestyle(11 * T, 11 * T, "blue"), freestyle(12 * T, 12 * T, "green")];
    expect([10.5, 11, 11.9, 12, 13.9].map((s) => ideal(notes, s))).toEqual([0, 1, 1, -1, -1]);
  });

  it("revient d'un repère tenu à sa fin, sauf si le suivant l'a déjà repris", () => {
    expect([11.4, 11.5].map((s) => ideal([freestyle(11 * T, 11.5 * T, "blue")], s))).toEqual([1, 0]);
    const chevauches = [freestyle(11 * T, 12 * T, "blue"), freestyle(11.5 * T, 13 * T, "green")];
    expect([11.2, 11.6, 12.5, 13].map((s) => ideal(chevauches, s))).toEqual([1, -1, -1, 0]);
  });

  it("part du Crossfader attendu, et y revient", () => {
    const notes = [crossfade(9 * T, "blue"), freestyle(11 * T, 12 * T, "green")];
    expect([10, 11, 12].map((s) => ideal(notes, s))).toEqual([1, -1, 1]);
  });

  it("n'existe que dans une Zone freestyle", () => {
    expect(ideal([], 9.9)).toBeNull();
    expect(ideal([], 14)).toBeNull();
  });
});

describe("Zone de crossfade freestyle", () => {
  it("a deux rails au-delà des butées du Crossfader et ses barres, sans plaque ni icône", () => {
    const p = plan([], 9 * T);
    expect(p.placements.filter((q) => q.role !== "barre" && q.role !== "crossfader")).toEqual([]);
    expect(p.placements.filter((q) => q.role === "barre")).toHaveLength(1);
    const rails = role(p.traits, "zone");
    expect(rails.map((r) => r.a.x)).toEqual([-1.85, 1.85]);
    expect(rails.every((r) => r.couleur === neon.crossfade && r.a.z === 10 && r.b.z === 20)).toBe(true);
  });

  it("pendant la Zone, ses rails et sa ligne descendent jusqu'au rail du marqueur", () => {
    const traits = plan([], 11 * T).traits;
    expect(role(traits, "zone").every((r) => r.a.z === Z_RAIL)).toBe(true);
    expect(Math.min(...role(traits, "ideal").map((t) => t.a.z))).toBeCloseTo(Z_RAIL, 6);
    expect(Math.min(...role(plan([], 9 * T).traits, "ideal").map((t) => t.a.z))).toBeCloseTo(10, 6);
  });

  it("sa ligne passe là où serait le marqueur, et jamais hors de la Zone", () => {
    const traits = plan([freestyle(11 * T, 12 * T, "blue")], 10 * T).traits;
    expect(abscisses(traits, 0.1, 9.9)).toEqual(new Set([0]));
    expect(abscisses(traits, 10.1, 19.9)).toEqual(new Set([1.6]));
    const fin = role(plan([], 13 * T).traits, "ideal");
    expect(Math.max(...fin.map((t) => t.b.z))).toBeLessThanOrEqual(10);
  });

  it("le Fil Red n'y vibre pas : il passerait par-dessus la ligne", () => {
    const stems = { niveaux: { green: 1, blue: 1, red: 1 }, secondes: { green: 0.03, blue: 0.03, red: 0.03 }, calme: false, signal: false };
    const zones = [zone("freestyle-crossfade", 11 * T, 11.5 * T, "red")];
    const fil = new PlanHighway([], zones, neon).composer(10 * T, 0, 0, null, 0, stems).traits.filter((t) => t.role === "fil" && t.lane === "red");
    const haut = (de: number, a: number) => Math.max(...fil.filter((t) => t.a.z >= de && t.b.z <= a).map((t) => Math.abs(t.y)));
    expect(haut(10, 15)).toBe(0);
    expect(haut(0, 9.5)).toBeGreaterThan(0.01);
  });

  it("ses tirets avancent avec la Zone", () => {
    const premier = (position: number) => role(plan([], position).traits, "ideal")[0].a.z;
    expect(premier(9 * T) - premier(9.1 * T)).toBeCloseTo(1, 6);
  });
});

describe("repère freestyle", () => {
  const chevron = (traits: readonly Trait[], de: number, a: number) => role(traits, "suggestion").filter((t) => t.a.z > de && t.a.z < a);
  const milieu = (ts: readonly Trait[]) => {
    const xs = ts.flatMap((t) => [t.a.x, t.b.x]);
    return (Math.min(...xs) + Math.max(...xs)) / 2;
  };

  it("est un double chevron jaune en tirets, au milieu de la marche de la ligne", () => {
    const p = plan([freestyle(11 * T, 11 * T, "green")], 10 * T);
    const c = chevron(p.traits, 9, 11);
    expect(c.length).toBeGreaterThan(6);
    expect(c.every((t) => t.couleur === neon.crossfade && !t.raccord)).toBe(true);
    expect(milieu(c)).toBeCloseTo(-0.8, 1);
    expect(p.placements.filter((q) => ["note", "trainee"].includes(q.role))).toEqual([]);
  });

  it("compte parmi les Notes rendues tant qu'il est à l'écran, dans une Zone ou non", () => {
    const notes = [freestyle(11 * T, 11 * T, "green")];
    for (const zones of [[LIBRE], []]) {
      expect([8, 10, 12].map((s) => plan(notes, s * T, zones).notes)).toEqual([[], [0], []]);
    }
  });

  it("montre aussi le retour d'un repère tenu", () => {
    const traits = plan([freestyle(10.5 * T, 11.5 * T, "blue")], 10 * T).traits;
    expect(chevron(traits, 4, 6).length).toBeGreaterThan(0);
    expect(chevron(traits, 14, 16).length).toBe(chevron(traits, 4, 6).length);
  });

  it("ne montre pas le retour d'un repère tenu que le suivant a repris", () => {
    const notes = [freestyle(10.5 * T, 11.2 * T, "blue"), freestyle(11 * T, 11.8 * T, "green")];
    const traits = plan(notes, 10 * T).traits;
    expect(chevron(traits, 11.5, 12.5)).toEqual([]);
    expect(abscisses(traits, 12.5, 17.5)).toEqual(new Set([-1.6]));
  });

  it("reste visible quand il redemande le même côté, ou hors de toute Zone", () => {
    const meme = plan([freestyle(10.5 * T, 10.5 * T, "blue"), freestyle(11 * T, 11 * T, "blue")], 10 * T).traits;
    expect(milieu(chevron(meme, 9, 11))).toBeCloseTo(1.6, 1);
    expect(chevron(plan([freestyle(11 * T, 11 * T, "blue")], 10 * T, []).traits, 9, 11).length).toBeGreaterThan(0);
  });
});
