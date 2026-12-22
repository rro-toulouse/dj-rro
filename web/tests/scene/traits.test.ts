// Ce que le code dessine sur le highway (ADR 0022) : un Fil par Lane, la ligne de frappe, ses
// anneaux et les lignes de temps.

import { describe, expect, it } from "vitest";
import { Theme } from "../../src/highway/theme";
import type { Note, Tempo, Zone } from "../../src/highway/timeline";
import { PlanHighway } from "../../src/scene/plan-highway";
import type { RoleTrait, Trait } from "../../src/scene/traits";
import { crossfade, note, T, zone } from "../highway/aide";

const neon = Theme.NEON;

function traits(notes: Note[], zones: Zone[] = [], o: { position?: number; crossfader?: number; tempos?: Tempo[] } = {}) {
  const plan = new PlanHighway(notes, zones, neon, {}, o.tempos ?? []);
  return plan.composer(o.position ?? 10 * T, 0, o.crossfader ?? 0, null, 0).traits;
}

const de = (liste: readonly Trait[], role: RoleTrait, lane?: string) =>
  liste.filter((t) => t.role === role && (lane === undefined || t.lane === lane));
const enTravers = (t: Trait) => Math.abs(t.b.z - t.a.z) < 1e-4;
const enBiais = (t: Trait) => !enTravers(t) && Math.abs(t.b.x - t.a.x) > 1e-4;

describe("Fils", () => {
  it("un Fil droit par Lane, Red compris, de derrière la ligne de frappe au bout du highway", () => {
    const t = traits([]);
    for (const [lane, x] of [["green", -1], ["red", 0], ["blue", 1]] as const) {
      const fil = de(t, "fil", lane);
      expect(Math.min(...fil.map((s) => s.a.z))).toBeCloseTo(-2.5);
      expect(Math.max(...fil.map((s) => s.b.z))).toBeCloseTo(20);
      expect(fil.every((s) => s.a.x === x && s.b.x === x)).toBe(true);
      expect(fil[0].couleur).toEqual(neon.lane(lane));
    }
  });

  it("le Fil Green fait une marche vers l'extérieur pour le Crossfader attendu, Red reste droit", () => {
    const t = traits([crossfade(11 * T, "green")]);

    const marche = de(t, "fil", "green").filter(enTravers);
    expect(marche).toHaveLength(1);
    expect([marche[0].a.x, marche[0].b.x]).toEqual([-1, -1.6]);
    expect(marche[0].a.z).toBeCloseTo(10);
    expect(de(t, "fil", "red").every((s) => s.a.x === 0 && s.b.x === 0)).toBe(true);
    expect(de(t, "fil", "blue").every((s) => s.a.x === 1 && s.b.x === 1)).toBe(true);
  });

  it("un spike fait une pointe, au jeton Spike", () => {
    const t = traits([note("spike", 11 * T, 11 * T + T / 5, { target: "green" })]);

    const pointe = de(t, "fil", "green").filter(enBiais);
    expect(pointe).toHaveLength(2);
    expect(pointe.every((s) => s.couleur === neon.spike)).toBe(true);
    expect(pointe[0].b.x).toBeCloseTo(-1.6);
    expect(de(t, "fil", "red").filter(enBiais)).toEqual([]);
  });

  it("les Fils Green et Blue passent en pointillés pendant une Zone de crossfade freestyle", () => {
    const t = traits([], [zone("freestyle-crossfade", 10 * T + T / 2, 11 * T, "red")]);

    for (const lane of ["green", "blue"] as const) {
      const tirets = de(t, "fil", lane).filter((s) => s.a.z >= 5 - 1e-4 && s.b.z <= 10 + 1e-4);
      expect(tirets.length).toBe(10);
      expect(tirets.every((s) => Math.abs(s.b.z - s.a.z - 0.3) < 1e-4)).toBe(true);
    }
    expect(de(t, "fil", "red")).toHaveLength(2);
  });

  it("le Fil du Stem coupé par le Crossfader est atténué, jamais Red", () => {
    const eclat = (crossfader: number, lane: string) => de(traits([], [], { crossfader }), "fil", lane)[0].eclat;
    const plein = eclat(0, "blue");

    expect(eclat(0, "green")).toBe(plein);
    expect(eclat(-1, "blue")).toBeLessThan(plein * 0.4);
    expect(eclat(-1, "green")).toBe(plein);
    expect(eclat(1, "green")).toBeLessThan(plein * 0.4);
    expect(eclat(-1, "red")).toBe(plein);
    // La courbe de coupe (engine.md §3.2) : Blue est encore entier à −0,85.
    expect(eclat(-0.85, "blue")).toBeCloseTo(plein);
  });
});

describe("Ligne de frappe", () => {
  it("une ligne blanche d'un Fil écarté à l'autre, et trois anneaux sur chaque Fil", () => {
    const t = traits([crossfade(9 * T, "green")]);

    const [ligne] = de(t, "ligne");
    expect([ligne.a.x, ligne.b.x]).toEqual([-2, 2]);
    expect(ligne.a.z).toBe(0);
    for (const [lane, x] of [["green", -1.6], ["red", 0], ["blue", 1]] as const) {
      const anneaux = de(t, "anneau", lane);
      const rayons = new Set(anneaux.map((s) => Math.hypot(s.a.x - x, s.a.z).toFixed(3)));
      expect(rayons.size).toBe(3);
    }
  });
});

describe("Lignes de temps", () => {
  const tempos: Tempo[] = [{ startFrames: 0, beatFrames: T / 2 }];

  it("une ligne par temps visible, qui vient vers le joueur, plus marquée tous les quatre temps", () => {
    const t = de(traits([], [], { tempos, position: 10 * T }), "temps");

    expect(t.map((s) => s.a.z)).toEqual([0, 5, 10, 15, 20]);
    expect(t[0].eclat).toBeGreaterThan(t[1].eclat);
    expect(t[4].eclat).toBe(t[0].eclat);
    expect(de(traits([], [], { tempos, position: 10 * T + T / 4 }), "temps")[0].a.z).toBeCloseTo(2.5);
  });

  it("aucune sans Marker de tempo", () => {
    expect(de(traits([]), "temps")).toEqual([]);
  });

  it("un nouveau Marker de tempo recale les temps", () => {
    const deux = [...tempos, { startFrames: 10 * T + T / 4, beatFrames: T }];
    const z = de(traits([], [], { tempos: deux, position: 10 * T }), "temps").map((s) => s.a.z);

    expect(z).toEqual([0, 2.5, 12.5]);
  });
});
