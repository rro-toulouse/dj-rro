// Thèmes (PRD M8, #192, CA-5), traduit de ThemeTests : trois thèmes prédéfinis. « Contraste élevé »
// distingue aussi les Lanes par la forme de leurs Notes, sans compter sur la seule couleur.

import { describe, expect, it } from "vitest";
import { Theme } from "../../src/highway/theme";

const LANES = ["green", "red", "blue"] as const;

describe("Theme", () => {
  it("il y a trois thèmes et Néon est le thème par défaut", () => {
    expect(Theme.ALL.map((t) => t.id)).toEqual(["neon", "high-contrast", "sober"]);
    expect(Theme.ALL.map((t) => t.name)).toEqual(["Néon", "Contraste élevé", "Sobre"]);
    expect(Theme.DEFAULT).toBe(Theme.NEON);
  });

  it.each([
    ["neon", "neon"],
    ["high-contrast", "high-contrast"],
    ["sober", "sober"],
    ["inconnu", "neon"],
    [null, "neon"],
  ])("un thème se retrouve par son identifiant (%s)", (id, attendu) => {
    expect(Theme.fromId(id).id).toBe(attendu);
  });

  it("dans chaque thème les couleurs des Lanes sont distinctes", () => {
    for (const theme of Theme.ALL) {
      const couleurs = LANES.map((l) => theme.lane(l));
      for (let i = 0; i < couleurs.length; i++) {
        for (let j = i + 1; j < couleurs.length; j++) {
          expect(couleurs[i].distanceTo(couleurs[j]), `${theme.id} : ${LANES[i]} et ${LANES[j]}`).toBeGreaterThan(0.3);
        }
      }
    }
  });

  it("le Contraste élevé donne une forme par Lane", () => {
    expect(new Set(LANES.map((l) => Theme.HIGH_CONTRAST.shape(l))).size).toBe(3);
  });

  it("les autres thèmes gardent la même forme pour toutes les Lanes", () => {
    for (const theme of [Theme.NEON, Theme.SOBER]) {
      expect(new Set(LANES.map((l) => theme.shape(l))).size, theme.id).toBe(1);
    }
  });

  it("le thème Sobre brille moins que le Néon", () => {
    expect(Theme.SOBER.noteGlow).toBeLessThan(Theme.NEON.noteGlow);
    expect(Theme.SOBER.bloomIntensity).toBeLessThan(Theme.NEON.bloomIntensity);
  });

  it("une Lane sans couleur propre est grise", () => {
    const gris = Theme.NEON.lane("all");
    expect([gris.r, gris.g, gris.b]).toEqual([0.5, 0.5, 0.5]);
  });
});
