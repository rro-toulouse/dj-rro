// L'Euphoria et le Rewind dans le plan du highway (ADR 0022) : les brins autour des Fils, les Fils
// qui gardent leur couleur, et ce que la page fait à l'image.

import { describe, expect, it } from "vitest";
import { HighwayFeedback } from "../../src/highway/highway-feedback";
import { Theme } from "../../src/highway/theme";
import { PlanHighway, type Niveaux, type Plan } from "../../src/scene/plan-highway";
import type { LectureStems } from "../../src/scene/traits";
import { T } from "../highway/aide";

const stems = (calme: boolean): LectureStems => ({
  niveaux: { green: 0, blue: 0, red: 0 },
  secondes: { green: 0, blue: 0, red: 0 },
  calme,
  signal: false,
});

function plan(niveaux: Niveaux, { euphoria = niveaux.euphorie > 0, t = 100, calme = false } = {}): Plan {
  const retour = new HighwayFeedback([]);
  retour.update([], 0, euphoria, niveaux.rembobinage > 0, t);
  return new PlanHighway([], [], Theme.NEON).composer(10 * T, 0, 0, retour, t, stems(calme), null, niveaux);
}

const SANS = { euphorie: 0, rembobinage: 0 };
const EUPHORIE = { euphorie: 1, rembobinage: 0 };
const brins = (p: Plan, lane: string) => p.traits.filter((t) => t.role === "brin" && t.lane === lane);
const eloignement = (p: Plan) => Math.max(...brins(p, "green").map((t) => Math.hypot(t.a.x + 1, t.y)));

describe("Euphoria", () => {
  it("enroule trois brins autour de chaque Fil", () => {
    expect(brins(plan(SANS), "green")).toEqual([]);
    const p = plan(EUPHORIE);
    for (const lane of ["green", "red", "blue"]) {
      expect(brins(p, lane).length, lane).toBeGreaterThan(30);
    }
    // Ils tournent autour de lui : des deux côtés, dessus et dessous.
    expect(Math.min(...brins(p, "green").map((t) => t.y))).toBeLessThan(-0.08);
    expect(Math.max(...brins(p, "green").map((t) => t.y))).toBeGreaterThan(0.08);
    expect(eloignement(p)).toBeLessThan(0.25);
  });

  it("ouvre les brins avec le filtre", () => {
    expect(eloignement(plan({ euphorie: 0.3, rembobinage: 0 }))).toBeLessThan(eloignement(plan(EUPHORIE)));
  });

  it("fait tourner les brins avec le temps, moins vite en mouvement réduit", () => {
    const tour = (calme: boolean) => {
      const y = (t: number) => brins(plan(EUPHORIE, { t, calme }), "green")[20].y;
      return Math.abs(y(100.05) - y(100));
    };
    expect(tour(true)).toBeGreaterThan(0);
    expect(tour(true)).toBeLessThan(tour(false));
  });

  it("garde aux Fils et aux anneaux la couleur de leur Lane", () => {
    const couleurs = (p: Plan) => p.traits.filter((t) => t.role === "fil" || t.role === "anneau").map((t) => t.couleur);
    expect(couleurs(plan(EUPHORIE))).toEqual(couleurs(plan(SANS)));
  });

  it("dit à la page le niveau du filtre, la pulsation du temps et le mouvement réduit", () => {
    expect(plan(SANS).effets).toMatchObject({ euphorie: 0, rembobinage: 0, calme: false });
    expect(plan({ euphorie: 0.4, rembobinage: 0.7 }, { calme: true }).effets).toMatchObject({ euphorie: 0.4, rembobinage: 0.7, calme: true });
    const retour = new HighwayFeedback([]);
    retour.update([], 1, true, false, 100);
    const p = new PlanHighway([], [], Theme.NEON).composer(10 * T, 0, 0, retour, 100, stems(false), null, EUPHORIE);
    expect(p.effets.pulsation).toBe(1);
  });
});
