// Le filtre de l'Euphoria et la teinte du Rewind (ADR 0022) : la formule du shader (filtre-euphorie.ts),
// appliquée aux couleurs des trois Thèmes.

import { describe, expect, it } from "vitest";
import { filtrerEuphorie, teinterRewind } from "../src/art/filtre-euphorie";
import { Theme, ThemeColor } from "../src/highway/theme";

const NOIR = new ThemeColor(0, 0, 0);
const GRIS = new ThemeColor(0.3, 0.3, 0.3);
const filtrer = (theme: Theme, c: ThemeColor, voile = 1) => filtrerEuphorie(c, theme.euphoriaColor, voile);

describe("Filtre de l'Euphoria", () => {
  it("n'a aucun effet fermé", () => {
    for (const theme of Theme.ALL) {
      expect(filtrer(theme, GRIS, 0).distanceTo(GRIS)).toBeCloseTo(0, 9);
    }
  });

  it("teinte les noirs et les gris de la couleur Euphoria du Thème", () => {
    for (const theme of Theme.ALL) {
      const e = theme.euphoriaColor;
      const noir = filtrer(theme, NOIR);
      expect(noir.distanceTo(NOIR), theme.id).toBeGreaterThan(0.005);
      const gris = filtrer(theme, GRIS);
      // La composante forte de la teinte prend le pas sur la faible.
      const [forte, faible] = (["r", "g", "b"] as const).slice().sort((a, b) => e[b] - e[a]).filter((_, i) => i !== 1);
      expect(gris[forte] - gris[faible], theme.id).toBeGreaterThan(0.03);
    }
  });

  it("laisse leur teinte aux couleurs franches", () => {
    const rouge = new ThemeColor(0.9, 0.2, 0.2);
    for (const theme of Theme.ALL) {
      expect(filtrer(theme, rouge).distanceTo(rouge), theme.id).toBeLessThan(0.03);
    }
  });

  it.each(Theme.ALL.map((t) => [t.id, t] as const))("garde les couleurs de Lane et du Crossfader distinctes : %s", (_, theme) => {
    const couleurs = [theme.green, theme.red, theme.blue, theme.crossfade];
    for (const [i, a] of couleurs.entries()) {
      for (const b of couleurs.slice(i + 1)) {
        expect(filtrer(theme, a).distanceTo(filtrer(theme, b))).toBeGreaterThan(0.75 * a.distanceTo(b));
      }
      expect(filtrer(theme, a).distanceTo(a)).toBeLessThan(0.2);
    }
  });

  it("est violette en Néon, violet doux en Sobre et jaune en Contraste élevé", () => {
    const { r, g, b } = Theme.NEON.euphoriaColor;
    expect(b).toBeGreaterThan(r);
    expect(r).toBeGreaterThan(g);
    const sobre = Theme.SOBER.euphoriaColor;
    expect(sobre.b).toBeGreaterThan(sobre.r);
    expect(sobre.r).toBeGreaterThan(sobre.g);
    // Plus doux : moins saturé que Néon.
    expect((sobre.b - sobre.g) / sobre.b).toBeLessThan((b - g) / b);
    expect(Theme.HIGH_CONTRAST.euphoriaColor).toEqual(new ThemeColor(0.95, 0.9, 0.25));
  });
});

describe("Teinte du Rewind", () => {
  it("tire l'image vers la couleur Rewind du Thème, à la mesure de son niveau", () => {
    for (const theme of Theme.ALL) {
      const r = theme.rewindColor;
      expect(teinterRewind(GRIS, r, 0).distanceTo(GRIS)).toBeCloseTo(0, 9);
      const plein = teinterRewind(GRIS, r, 1);
      expect(plein.distanceTo(GRIS), theme.id).toBeGreaterThan(0.03);
      expect(plein.r - plein.g).toBeGreaterThan(0);
    }
  });
});
