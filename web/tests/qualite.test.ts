// Ce que le jeu lâche quand les frames durent trop (ADR 0022).

import { describe, expect, it } from "vitest";
import { Qualite } from "../src/art/qualite";

/** Le nombre de baisses annoncées sur `n` frames de `ms`. */
function jouer(q: Qualite, n: number, ms: number): number {
  let baisses = 0;
  for (let i = 0; i < n; i++) {
    baisses += q.mesurer(ms) ? 1 : 0;
  }
  return baisses;
}

const etat = ({ nettete, remanence, echelle, signal }: Qualite) => ({ nettete, remanence, echelle, signal });

/** L'état au départ, puis après chaque baisse, sur une machine toujours trop lente. */
function descente(q: Qualite): ReturnType<typeof etat>[] {
  const etats = [etat(q)];
  while (jouer(q, 60, 30) === 1) {
    etats.push(etat(q));
  }
  return etats;
}

describe("Qualite", () => {
  it("garde tout à 60 images par seconde", () => {
    const q = new Qualite();
    expect(jouer(q, 600, 16.7)).toBe(0);
    expect(etat(q)).toEqual({ nettete: "haute", remanence: true, echelle: 1, signal: true });
  });

  it("lâche, dans l'ordre : un niveau de netteté, la rémanence, le bloom, la netteté, puis le Signal", () => {
    expect(descente(new Qualite())).toEqual([
      { nettete: "haute", remanence: true, echelle: 1, signal: true },
      { nettete: "moyenne", remanence: true, echelle: 1, signal: true },
      { nettete: "moyenne", remanence: false, echelle: 1, signal: true },
      { nettete: "moyenne", remanence: false, echelle: 0.5, signal: true },
      { nettete: "moyenne", remanence: false, echelle: 0.25, signal: true },
      { nettete: "basse", remanence: false, echelle: 0.25, signal: true },
      { nettete: "basse", remanence: false, echelle: 0.25, signal: false },
    ]);
  });

  it("ne touche jamais à une netteté forcée, et lâche quand même les effets", () => {
    for (const nettete of ["basse", "moyenne", "haute"] as const) {
      expect(descente(new Qualite(nettete))).toEqual([
        { nettete, remanence: true, echelle: 1, signal: true },
        { nettete, remanence: false, echelle: 1, signal: true },
        { nettete, remanence: false, echelle: 0.5, signal: true },
        { nettete, remanence: false, echelle: 0.25, signal: true },
        { nettete, remanence: false, echelle: 0.25, signal: false },
      ]);
    }
  });

  it("baisse aussi sur une machine sans carte graphique, à 3 images par seconde", () => {
    const q = new Qualite();
    expect(jouer(q, 60, 300)).toBe(1);
    expect(q.nettete).toBe("moyenne");
  });

  it("passe d'Auto à un niveau forcé, et retrouve en revenant le niveau que la machine tient", () => {
    const q = new Qualite();
    jouer(q, 60, 30);
    q.forcer("haute");
    expect(etat(q)).toEqual({ nettete: "haute", remanence: true, echelle: 1, signal: true });
    expect(q.netteteAuto).toBe("moyenne");
    jouer(q, 60, 30);
    expect(etat(q)).toEqual({ nettete: "haute", remanence: false, echelle: 1, signal: true });
    q.forcer(null);
    expect(etat(q)).toEqual({ nettete: "moyenne", remanence: false, echelle: 1, signal: true });
  });

  it("garde sa mesure en cours quand le même choix est répété", () => {
    const q = new Qualite();
    jouer(q, 59, 30);
    q.forcer(null);
    expect(jouer(q, 1, 30)).toBe(1);
  });

  it("ne remonte pas quand les frames redeviennent rapides", () => {
    const q = new Qualite();
    jouer(q, 120, 30);
    const apres = etat(q);
    expect(jouer(q, 600, 16)).toBe(0);
    expect(etat(q)).toEqual(apres);
  });

  it("dit combien d'étapes sont lâchées, sur combien", () => {
    const q = new Qualite();
    expect(q.baisses).toEqual({ faites: 0, total: 6 });
    jouer(q, 120, 30);
    expect(q.baisses).toEqual({ faites: 2, total: 6 });
    expect(new Qualite("haute").baisses).toEqual({ faites: 0, total: 4 });
  });

  it("ignore quelques à-coups et les intervalles d'un onglet caché", () => {
    const q = new Qualite();
    for (let i = 0; i < 600; i++) {
      q.mesurer(i % 10 === 0 ? 40 : 16);
      q.mesurer(1000);
    }
    expect(q.baisses.faites).toBe(0);
  });
});
