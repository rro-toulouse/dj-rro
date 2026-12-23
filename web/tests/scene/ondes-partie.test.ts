// Les Fils et le Signal bougent avec les Stems (ADR 0022) : la position lue et les traits dessinés.

import { describe, expect, it } from "vitest";
import { Theme } from "../../src/highway/theme";
import type { Snapshot } from "../../src/moteur/etat";
import { etatDuSnapshot } from "../../src/scene/pilotage";
import { PlanHighway } from "../../src/scene/plan-highway";
import type { LectureStems, Trait } from "../../src/scene/traits";
import { note, T } from "../highway/aide";

const snapshot = (o: Partial<Snapshot>): Snapshot =>
  ({ songPosition: 10 * T, greenDeckPosition: 10 * T, blueDeckPosition: 10 * T, videoOffset: 0, rewinding: false, ...o }) as Snapshot;

describe("position lue de chaque Stem", () => {
  it("un Scratch : le Deck du Stem scratché, la Song Position pour Red", () => {
    const etat = etatDuSnapshot(snapshot({ greenDeckPosition: 9 * T, blueDeckPosition: 11 * T }));
    expect(etat.positions).toEqual({ green: 9 * T, blue: 11 * T, red: 10 * T });
  });

  it("un Rewind : la tête de Rewind, la Song Position, pour les trois", () => {
    const etat = etatDuSnapshot(snapshot({ songPosition: 4 * T, greenDeckPosition: 12 * T, rewinding: true }));
    expect(etat.positions).toEqual({ green: 4 * T, blue: 4 * T, red: 4 * T });
  });
});

const lecture = (o: Partial<LectureStems> = {}): LectureStems => ({
  niveaux: { green: 0, blue: 0, red: 0 },
  secondes: { green: 10, blue: 10, red: 10 },
  calme: false,
  signal: true,
  ...o,
});

const traits = (stems: LectureStems) => new PlanHighway([], [], Theme.NEON).composer(10 * T, 0, 0, null, 0, stems).traits;
const fil = (liste: readonly Trait[], lane: string) => liste.filter((t) => t.role === "fil" && t.lane === lane);
const ecart = (liste: readonly Trait[]) => Math.max(...liste.map((t) => Math.abs(t.y)));
const hauteur = (liste: readonly Trait[]) => {
  const y = liste.filter((t) => t.role === "signal" && t.lane === "green").map((t) => t.y);
  return Math.max(...y) - Math.min(...y);
};

describe("Fils", () => {
  it("un Stem silencieux laisse son Fil à plat ; un Stem qui joue fait vibrer le sien seul", () => {
    const t = traits(lecture({ niveaux: { green: 1, blue: 0, red: 0 } }));
    expect(ecart(fil(t, "green"))).toBeGreaterThan(0.04);
    expect(ecart(fil(t, "blue"))).toBe(0);
  });

  it("une Note posée sur un Fil le pince : il ne passe pas par-dessus elle", () => {
    const stems = lecture({ niveaux: { green: 1, blue: 0, red: 0 } });
    // À 6 unités de la ligne de frappe, près d'un ventre de la vibration.
    const tap = note("tap", 10.6 * T, 10.6 * T, { lane: "green" });
    const pres = (liste: readonly Trait[]) => ecart(fil(liste, "green").filter((t) => Math.min(t.a.z, t.b.z) < 6.28 && Math.max(t.a.z, t.b.z) > 5.72));
    const avec = new PlanHighway([tap], [], Theme.NEON).composer(10 * T, 0, 0, null, 0, stems).traits;
    expect(pres(traits(stems))).toBeGreaterThan(0.03);
    expect(pres(avec)).toBeLessThan(0.01);
    // Plus loin, le Fil vibre toujours.
    expect(ecart(fil(avec, "green"))).toBeGreaterThan(0.04);
  });

  it("la vibration suit la position du Deck : la même position, la même image", () => {
    const a = (s: number) => traits(lecture({ niveaux: { green: 1, blue: 0, red: 0 }, secondes: { green: s, blue: 0, red: 0 } }));
    expect(a(3)).toEqual(a(3));
    expect(a(3.02)).not.toEqual(a(3));
  });

  it("la ligne de frappe ne bouge pas, et le mouvement réduit atténue la vibration", () => {
    const niveaux = { green: 1, blue: 1, red: 1 };
    const t = fil(traits(lecture({ niveaux })), "red");
    expect(t.filter((s) => Math.abs(s.a.z) < 1e-4).every((s) => s.y === 0)).toBe(true);
    expect(ecart(fil(traits(lecture({ niveaux, calme: true })), "red"))).toBeLessThan(ecart(t) / 2);
  });
});

describe("Signal à l'horizon", () => {
  it("une onde par Lane, au bout du highway, plus haute quand le Stem joue", () => {
    const repos = traits(lecture());
    const joue = traits(lecture({ niveaux: { green: 1, blue: 0, red: 0 } }));
    expect(new Set(repos.filter((t) => t.role === "signal").map((t) => t.lane))).toEqual(new Set(["green", "red", "blue"]));
    expect(repos.filter((t) => t.role === "signal").every((t) => t.a.z > 20)).toBe(true);
    expect(hauteur(joue)).toBeGreaterThan(hauteur(repos) * 2);
  });

  it("disparaît sur une machine lente ; les Fils restent", () => {
    const t = traits(lecture({ signal: false }));
    expect(t.filter((s) => s.role === "signal")).toEqual([]);
    expect(fil(t, "green").length).toBeGreaterThan(0);
  });
});
