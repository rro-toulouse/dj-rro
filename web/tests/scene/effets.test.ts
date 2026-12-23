// Les effets de coup dans le plan du highway (ADR 0022) : vibration, éclair, anneaux, étincelles,
// onde de choc, Fil terni et glitch.

import { describe, expect, it } from "vitest";
import { HighwayFeedback, type JudgeResultKind } from "../../src/highway/highway-feedback";
import { Theme } from "../../src/highway/theme";
import { PlanHighway, type Plan } from "../../src/scene/plan-highway";
import type { LectureStems, RoleTrait } from "../../src/scene/traits";
import { note, T } from "../highway/aide";

const NOTES = [note("tap", 10 * T, 10 * T, { lane: "green" }), note("tap", 10 * T, 12 * T, { lane: "blue" })];

/** Des Stems silencieux : seuls les effets font bouger les Fils. */
const stems = (calme: boolean): LectureStems => ({
  niveaux: { green: 0, blue: 0, red: 0 },
  secondes: { green: 0, blue: 0, red: 0 },
  calme,
  signal: false,
});

function plan(jugements: [JudgeResultKind, number][], age: number, calme = false): Plan {
  const retour = new HighwayFeedback(NOTES);
  retour.update(jugements.map(([kind, noteIndex]) => ({ kind, noteIndex })), 0, false, false, 100);
  return new PlanHighway(NOTES, [], Theme.NEON).composer(10 * T, 0, 0, retour, 100 + age, stems(calme));
}

const de = (p: Plan, role: RoleTrait, lane: string) => p.traits.filter((t) => t.role === role && t.lane === lane);
const amplitude = (p: Plan, lane: string) => Math.max(...de(p, "fil", lane).map((t) => Math.abs(t.y)));
const rayon = (p: Plan) => Math.max(...de(p, "anneau", "green").map((t) => Math.hypot(t.a.x + 1, t.a.z)));

describe("Coup réussi", () => {
  const repos = plan([], 0.05);
  const frappe = plan([["perfect", 0]], 0.05);

  it("le Fil vibre, lui seul", () => {
    expect(amplitude(repos, "green")).toBe(0);
    expect(amplitude(frappe, "green")).toBeGreaterThan(0.01);
    expect(amplitude(frappe, "red")).toBe(0);
  });

  it("un éclair remonte le Fil", () => {
    const sommet = (age: number) =>
      de(plan([["perfect", 0]], age), "fil", "green").reduce((m, t) => (t.eclat > m.eclat ? t : m)).a.z;

    expect(sommet(0.3)).toBeGreaterThan(sommet(0.1) + 5);
  });

  it("les anneaux gonflent", () => {
    expect(rayon(frappe)).toBeGreaterThan(rayon(repos) * 1.1);
  });

  it("des étincelles partent de la ligne de frappe, les mêmes à chaque fois", () => {
    expect(de(repos, "etincelle", "green")).toEqual([]);
    expect(de(frappe, "etincelle", "green").length).toBeGreaterThan(20);
    expect(de(plan([["perfect", 0]], 0.05), "etincelle", "green")).toEqual(de(frappe, "etincelle", "green"));
  });

  it("une onde de choc part du Fil et s'éteint", () => {
    expect(repos.effets.ondes).toEqual([]);
    const [onde] = frappe.effets.ondes;
    expect(onde.x).toBe(-1);
    const [plusTard] = plan([["perfect", 0]], 0.3).effets.ondes;
    expect(plusTard.rayon).toBeGreaterThan(onde.rayon);
    expect(plusTard.force).toBeLessThan(onde.force);
  });
});

describe("Note tenue", () => {
  it("le Fil vibre encore bien après le coup, jusqu'à la fin", () => {
    expect(amplitude(plan([["perfect", 1]], 3), "blue")).toBeGreaterThan(0.01);
    expect(amplitude(plan([["perfect", 1], ["hold-complete", 1]], 3), "blue")).toBe(0);
  });
});

describe("Note ratée", () => {
  it("le Fil se ternit, avec un glitch", () => {
    const eclat = (p: Plan) => de(p, "fil", "green")[0].eclat;
    const rate = plan([["miss", 0]], 0.02);

    expect(eclat(rate)).toBeLessThan(eclat(plan([], 0.02)) * 0.5);
    expect(rate.effets.glitch).toBeGreaterThan(0);
    expect(plan([], 0.02).effets.glitch).toBe(0);
  });
});

describe("Mouvement réduit", () => {
  const frappe = plan([["perfect", 0]], 0.05, true);

  it("ni onde de choc ni glitch", () => {
    expect(frappe.effets.ondes).toEqual([]);
    expect(plan([["miss", 0]], 0.02, true).effets.glitch).toBe(0);
  });

  it("moins de vibration et d'étincelles", () => {
    const plein = plan([["perfect", 0]], 0.05);
    expect(amplitude(frappe, "green")).toBeGreaterThan(0);
    expect(amplitude(frappe, "green")).toBeLessThan(amplitude(plein, "green") * 0.5);
    expect(de(frappe, "etincelle", "green").length).toBeLessThan(de(plein, "etincelle", "green").length / 2);
  });

  it("les éclats du coup restent", () => {
    const anneau = (p: Plan) => de(p, "anneau", "green")[0].eclat;
    expect(anneau(frappe)).toBeGreaterThan(anneau(plan([], 0.05, true)) * 1.5);
    expect(Math.max(...de(frappe, "fil", "green").map((t) => t.eclat))).toBeGreaterThan(de(plan([], 0.05, true), "fil", "green")[0].eclat * 1.5);
  });
});
