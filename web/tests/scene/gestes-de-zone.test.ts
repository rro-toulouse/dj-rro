// Les Zones dont le code dessine le geste (docs/art/notes.md N6, N8, N10, N11) : le bouton d'une Zone
// de sample, le disque d'une Scratch Zone et le cadran d'une Zone d'effets arrivent avec la Zone,
// puis se posent sur la ligne de frappe et suivent les gestes du joueur.

import { describe, expect, it } from "vitest";
import { Theme } from "../../src/highway/theme";
import type { Lane, Zone, ZoneKind } from "../../src/highway/timeline";
import { AU_REPOS, type Gestes } from "../../src/scene/gestes-de-zone";
import { PlanHighway } from "../../src/scene/plan-highway";
import type { RoleTrait, Trait } from "../../src/scene/traits";
import { crossfade, T, zone } from "../highway/aide";

const neon = Theme.NEON;

function plan(z: Zone, position: number, gestes: Partial<Gestes> = {}, notes = [] as ReturnType<typeof crossfade>[]) {
  return new PlanHighway(notes, [z], neon).composer(position, 0, 0, null, 0, null, null, undefined, { ...AU_REPOS, ...gestes });
}

const role = (traits: readonly Trait[], r: RoleTrait) => traits.filter((t) => t.role === r);
const centre = (traits: readonly Trait[]) => {
  const moyenne = (f: (t: Trait) => number) => traits.reduce((s, t) => s + f(t), 0) / traits.length;
  return { x: moyenne((t) => (t.a.x + t.b.x) / 2), z: moyenne((t) => (t.a.z + t.b.z) / 2) };
};
const lumiere = (traits: readonly Trait[]) => traits.reduce((s, t) => s + t.eclat * (t.couleur.r + t.couleur.g + t.couleur.b), 0);
/** L'angle d'une aiguille autour de (x, z), en degrés, dans le sens des aiguilles d'une montre depuis
 * l'horizon. */
const cap = (t: Trait, x: number, z: number) => (Math.atan2(t.b.x - x, t.b.z - z) * 180) / Math.PI;

const CAS: [ZoneKind, Lane, RoleTrait][] = [
  ["sample", "blue", "bouton"],
  ["scratch", "green", "disque"],
  ["effect", "red", "cadran"],
  ["effect", "all", "cadran"],
];

describe("une Zone dont le code dessine le geste", () => {
  it.each(CAS)("%s sur %s : deux rails et ses barres, sans plaque ni icône", (kind, lane) => {
    const p = plan(zone(kind, 10.5 * T, 11 * T, lane), 10 * T);
    expect(p.placements.filter((q) => q.role !== "barre" && q.role !== "crossfader")).toEqual([]);
    expect(p.placements.filter((q) => q.role === "barre")).toHaveLength(2);
    const rails = role(p.traits, "zone");
    expect(rails.map((r) => [r.a.z, r.b.z])).toEqual([[5, 10], [5, 10]]);
    const couleur = lane === "all" ? neon.accent : neon.lane(lane);
    expect(rails.every((r) => r.couleur === couleur)).toBe(true);
    const x = lane === "green" ? -1 : lane === "blue" ? 1 : 0;
    expect((rails[0].a.x + rails[1].a.x) / 2).toBeCloseTo(x, 6);
  });

  it.each(CAS)("%s sur %s : son geste arrive avec elle, se pose sur la ligne de frappe, puis part", (kind, lane, r) => {
    const z = zone(kind, 10.5 * T, 11 * T, lane);
    const arrive = centre(role(plan(z, 10 * T).traits, r));
    const pose = centre(role(plan(z, 10.75 * T).traits, r));
    // Un cadran est un demi-cercle : seul l'écart entre les deux places compte.
    expect(arrive.z - pose.z).toBeCloseTo(5, 1);
    expect(role(plan(z, 11 * T).traits, r)).toEqual([]);
    expect(role(plan(z, 8 * T).traits, r)).toEqual([]);
  });

  it("suit son Fil quand le Crossfader attendu l'écarte", () => {
    const z = zone("sample", 10 * T, 12 * T, "blue");
    const notes = [crossfade(11 * T, "blue")];
    expect(centre(role(plan(z, 10.5 * T, {}, notes).traits, "bouton")).x).toBeCloseTo(1, 1);
    expect(centre(role(plan(z, 11.5 * T, {}, notes).traits, "bouton")).x).toBeCloseTo(1.6, 1);
  });
});

describe("Zone de sample", () => {
  const z = zone("sample", 10 * T, 11 * T, "blue");
  const bouton = (boutons: number) => lumiere(role(plan(z, 10.5 * T, { boutons }).traits, "bouton"));

  it("son bouton s'allume quand le joueur appuie sur le bouton de sa Lane, et seulement lui", () => {
    expect(bouton(4)).toBeGreaterThan(1.2 * bouton(0));
    expect(bouton(1 | 2)).toBe(bouton(0));
  });

  it("n'annonce aucun disque", () => {
    expect(role(plan(z, 10.5 * T).traits, "disque")).toEqual([]);
  });
});

describe("Scratch Zone", () => {
  const z = zone("scratch", 10 * T, 11 * T, "green");
  const repere = (green: number) => {
    const [r] = role(plan(z, 10.5 * T, { decks: { green, blue: 0 } }).traits, "aiguille");
    return cap(r, -1, 0);
  };
  const ecart = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

  it("son repère tourne avec le Deck, comme le plateau : 0,4 tour par seconde, en avant dans le sens des aiguilles d'une montre", () => {
    expect(ecart(repere(0), repere(T / 4))).toBeCloseTo(36, 3);
    expect(ecart(repere(0), repere(-T / 4))).toBeCloseTo(-36, 3);
  });

  it("ne tourne pas avec l'autre Deck", () => {
    const [a, b] = [0, T / 4].map((blue) => role(plan(z, 10.5 * T, { decks: { green: 0, blue } }).traits, "aiguille")[0]);
    expect(b).toEqual(a);
  });
});

describe("Zone d'effets", () => {
  const z = zone("effect", 10 * T, 11 * T, "all");
  const traits = (effet: number) => plan(z, 10.5 * T, { effet }).traits;

  it("son aiguille est à la vraie valeur de l'effet : à gauche à 0, vers l'horizon à 0,5, à droite à 1", () => {
    const caps = [0, 0.25, 0.5, 0.75, 1].map((effet) => {
      const [a] = role(traits(effet), "aiguille");
      // L'arc est aplati : l'angle se lit une fois l'arc remis rond.
      const { x, z: haut } = { x: a.b.x, z: a.b.z };
      const droite = role(traits(1), "aiguille")[0].b.x;
      const sommet = role(traits(0.5), "aiguille")[0].b.z;
      return Math.round((Math.atan2(x / droite, haut / sommet) * 180) / Math.PI);
    });
    expect(caps).toEqual([-90, -45, 0, 45, 90]);
  });

  it("son arc se remplit jusqu'à l'aiguille", () => {
    const [vide, moitie, plein] = [0, 0.5, 1].map((e) => lumiere(role(traits(e), "cadran")));
    expect(moitie).toBeGreaterThan(vide);
    expect(plein - vide).toBeCloseTo(2 * (moitie - vide), 5);
  });

  it("le cadran de toutes les Lanes va d'un bout à l'autre de la ligne de frappe, celui d'une Lane reste sur elle", () => {
    const largeur = (lane: Lane) => {
      const xs = role(plan(zone("effect", 10 * T, 11 * T, lane), 10.5 * T).traits, "cadran").flatMap((t) => [t.a.x, t.b.x]);
      return [Math.min(...xs), Math.max(...xs)];
    };
    expect(largeur("all")[0]).toBeCloseTo(-2, 5);
    expect(largeur("all")[1]).toBeCloseTo(2, 5);
    expect(largeur("green")[0]).toBeGreaterThan(-1.8);
    expect(largeur("green")[1]).toBeLessThan(-0.2);
  });
});
