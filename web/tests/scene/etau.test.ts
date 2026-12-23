// Zone de centre forcé (docs/art/notes.md N12) : deux rails discrets encadrent le centre pendant la
// Zone, un crochet marque leurs bouts et deux mors tiennent le marqueur du Crossfader. Et spike
// (N14) : la pointe des Fils, seule, l'annonce.

import { describe, expect, it } from "vitest";
import { Theme } from "../../src/highway/theme";
import type { Note, Zone } from "../../src/highway/timeline";
import { PlanHighway } from "../../src/scene/plan-highway";
import { Z_RAIL, type RoleTrait, type Trait } from "../../src/scene/traits";
import { arrondi, crossfade, spike, T, zone } from "../highway/aide";

const neon = Theme.NEON;
const FORCE = zone("forced-centre", 11 * T, 12 * T, "red");

const composer = (notes: Note[], zones: Zone[], position: number, crossfader = 0) => new PlanHighway(notes, zones, neon).composer(position, 0, crossfader, null, 0);
const plan = (position: number) => composer([], [FORCE], position);
const role = (traits: readonly Trait[], r: RoleTrait) => traits.filter((t) => t.role === r);
/** Les morceaux de rail de droite, de l'entrée vers la sortie. */
const droite = (position: number) => role(plan(position).traits, "zone").filter((t) => t.a.x > 0).sort((a, b) => a.a.z - b.a.z);

describe("Zone de centre forcé", () => {
  it("n'a ni plaque, ni icône, ni barres : ses rails au jeton Crossfade la dessinent", () => {
    const p = plan(10 * T);
    expect(p.placements.map((q) => q.role)).toEqual(["crossfader"]);
    expect(role(p.traits, "zone").every((t) => t.couleur === neon.crossfade)).toBe(true);
  });

  it("encadre le centre de l'entrée à la sortie, un crochet vers l'extérieur à chaque bout", () => {
    const [entree, tenue] = droite(10 * T - T / 2);
    expect([arrondi(entree.a.x), arrondi(entree.b.x), entree.b.z]).toEqual([0.51, 0.36, 15]);
    expect(entree.b.z - entree.a.z).toBeCloseTo(0.15, 6);
    expect([tenue.a.x, tenue.b.x]).toEqual([0.36, 0.36]);
    const sortie = droite(10.5 * T)[2];
    expect([sortie.a.x, sortie.a.z, arrondi(sortie.b.x)]).toEqual([0.36, 15, 0.51]);
    expect(sortie.b.z - sortie.a.z).toBeCloseTo(0.15, 6);
  });

  it("ne coupe jamais les Fils Green et Blue", () => {
    const fils = role(plan(10.5 * T).traits, "fil").filter((t) => t.lane !== "red");
    const interieur = Math.min(...fils.flatMap((t) => [Math.abs(t.a.x), Math.abs(t.b.x)]));
    for (const t of role(plan(10.5 * T).traits, "zone")) {
      expect(Math.max(Math.abs(t.a.x), Math.abs(t.b.x)) + t.largeur / 2).toBeLessThan(interieur);
    }
  });

  it("reste en retrait des Fils : ses rails sont fins et ternes, ses crochets un peu moins, ses mors vifs", () => {
    const [crochet, rail] = droite(10.5 * T);
    const fil = role(plan(10.5 * T).traits, "fil").find((t) => t.lane === "red")!;
    const [mors] = role(plan(11.5 * T).traits, "mors");
    expect(rail.largeur).toBeLessThan(fil.largeur);
    expect(rail.eclat).toBeLessThan(0.5 * neon.noteGlow);
    expect(crochet.eclat).toBeGreaterThan(rail.eclat);
    expect(crochet.eclat).toBeLessThan(neon.noteGlow);
    expect(mors.eclat).toBeGreaterThan(neon.noteGlow);
  });

  it("est symétrique", () => {
    const rails = role(plan(10.5 * T).traits, "zone");
    expect(rails.filter((t) => t.a.x < 0).map((t) => [-t.a.x, t.a.z, -t.b.x, t.b.z])).toEqual(rails.filter((t) => t.a.x > 0).map((t) => [t.a.x, t.a.z, t.b.x, t.b.z]));
  });

  it("ne dépasse pas l'horizon, et entre par lui sans sauter", () => {
    // L'entrée de la Zone est encore au-delà de l'horizon ; son crochet y est déjà en partie.
    const [bout] = droite(9 * T - T / 100);
    expect(bout.b.z).toBeCloseTo(20, 6);
    expect(bout.b.x).toBeGreaterThan(0.36);
    expect(bout.b.x).toBeLessThan(0.51);
  });

  it("tient le marqueur entre deux mors, le temps de la Zone seulement", () => {
    const mors = (position: number) => role(plan(position).traits, "mors");
    expect(mors(11 * T - 1)).toEqual([]);
    expect(mors(12 * T)).toEqual([]);
    const deux = mors(11.5 * T);
    expect(deux).toHaveLength(2);
    expect(deux.every((t) => t.a.z === Z_RAIL && t.b.z === Z_RAIL)).toBe(true);
    expect(deux.map((t) => Math.sign(t.a.x)).sort()).toEqual([-1, 1]);
  });
});

describe("spike", () => {
  it("n'a pas de chevron : la pointe des Fils suffit, et il compte parmi les Notes rendues", () => {
    const p = composer([spike(11 * T, 11.2 * T, "green")], [], 10 * T);
    expect(p.placements.filter((q) => q.role === "note")).toEqual([]);
    expect(p.notes).toEqual([0]);
  });

  it("sa pointe garde tout son éclat sur un Fil que le Crossfader coupe", () => {
    // Le Crossfader en Blue coupe Green, dont le Fil est éteint ; la pointe y reste vive.
    const { traits } = composer([crossfade(9 * T, "blue"), spike(11 * T, 11.2 * T, "green")], [], 10 * T, 1);
    const fil = (lane: string, pointe: boolean) => role(traits, "fil").filter((t) => t.lane === lane && (t.couleur === neon.spike) === pointe);
    expect(fil("green", false)[0].eclat).toBeLessThan(fil("blue", false)[0].eclat);
    expect(fil("green", true)).toHaveLength(2);
    expect(fil("green", true).every((t) => t.eclat === fil("blue", true)[0].eclat)).toBe(true);
    expect(fil("green", true)[0].eclat).toBe(fil("blue", false)[0].eclat);
  });
});
