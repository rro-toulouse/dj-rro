// Retour visuel du jeu (PRD M8, #191, CA-4), traduit de HighwayFeedbackTests : ce que le highway
// montre après chaque jugement, sur la bonne Note, contre des jugements écrits à la main.

import { describe, expect, it } from "vitest";
import {
  HighwayFeedback,
  type JudgeResult,
  type JudgeResultKind,
} from "../../src/highway/highway-feedback";
import { crossfade, note, spike, T, zone } from "./aide";

const NOTES = [
  note("tap", T, T, { lane: "green" }), // 0 : tap
  note("tap", 2 * T, 3 * T, { lane: "blue" }), // 1 : Note tenue
  note("tap", 4 * T, 4 * T, { lane: "red" }), // 2 : tap
];

const retourNeuf = () => new HighwayFeedback(NOTES);

const jugement = (kind: JudgeResultKind, noteIndex: number): JudgeResult => ({ kind, noteIndex });

function juger(retour: HighwayFeedback, t: number, ...jugements: JudgeResult[]): void {
  retour.update(jugements, 0, false, false, t);
}

describe("HighwayFeedback", () => {
  it("sans jugement chaque Note est affichée normalement", () => {
    const retour = retourNeuf();
    juger(retour, 0);
    const aspect = retour.look(0);
    expect(aspect.visible).toBe(true);
    expect(aspect.glow).toBe(1);
  });

  it("une Note réussie disparaît et laisse un éclat qui s'éteint", () => {
    const retour = retourNeuf();

    juger(retour, 10, jugement("perfect", 0));

    expect(retour.look(0).visible).toBe(false);
    expect(retour.flash("green", 10)).toBeCloseTo(1, 6);
    expect(retour.flash("green", 10 + HighwayFeedback.FLASH_SECONDS / 2)).toBeCloseTo(0.5, 4);
    expect(retour.flash("green", 10 + HighwayFeedback.FLASH_SECONDS)).toBeCloseTo(0, 6);
    expect(retour.flash("red", 10), "pas d'éclat sur une autre Lane").toBe(0);
  });

  it("une Note tenue brille jusqu'à sa fin", () => {
    const retour = retourNeuf();

    juger(retour, 1, jugement("good", 1));
    expect(retour.look(1).visible).toBe(true);
    expect(retour.look(1).glow).toBe(HighwayFeedback.HELD_GLOW);

    juger(retour, 2, jugement("hold-complete", 1));
    expect(retour.look(1).visible).toBe(false);
    expect(retour.flash("blue", 2)).toBeCloseTo(1, 6);
  });

  it("une Note tenue cassée s'éteint sans éclat", () => {
    const retour = retourNeuf();
    juger(retour, 1, jugement("perfect", 1));

    juger(retour, 1.5, jugement("hold-broken", 1));

    expect(retour.look(1).visible).toBe(true);
    expect(retour.look(1).glow).toBe(HighwayFeedback.DIM_GLOW);
    expect(retour.flash("blue", 1.5)).toBe(0);
  });

  it("un crossfade sans chevron, déjà attendu au centre, est réussi sans éclat ni coup", () => {
    const f = new HighwayFeedback([crossfade(0, "centre"), crossfade(T, "blue"), crossfade(2 * T, "centre")]);

    f.update([{ kind: "perfect", noteIndex: 0 }], 0, false, false, 5);
    expect(f.flash("green", 5)).toBe(0);
    expect(f.coups(5)).toEqual([]);

    // Un crossfade qui demande un geste n'en a pas plus : il n'a pas de Lane.
    f.update([{ kind: "perfect", noteIndex: 2 }], 0, false, false, 6);
    expect(f.flash("green", 6)).toBe(0);
    expect(f.coups(6)).toEqual([]);
  });

  it("un crossfade sans chevron manqué garde le glitch d'une Note ratée, sans ternir de Fil", () => {
    const f = new HighwayFeedback([crossfade(0, "centre")]);
    f.update([{ kind: "miss", noteIndex: 0 }], 0, false, false, 5);
    expect(f.glitch(5)).toBe(1);
    expect(f.terne("green", 5)).toBe(0);
  });

  it("une Note manquée s'éteint en continuant de défiler", () => {
    const retour = retourNeuf();

    juger(retour, 5, jugement("miss", 2));

    expect(retour.look(2).visible).toBe(true);
    expect(retour.look(2).glow).toBe(HighwayFeedback.DIM_GLOW);
    expect(retour.look(0).glow, "les autres Notes ne changent pas").toBe(1);
  });

  it("chaque temps donne une pulsation qui décroît", () => {
    const retour = retourNeuf();

    retour.update([], 1, false, false, 3);
    expect(retour.beatPulse(3)).toBeCloseTo(1, 6);
    expect(retour.beatPulse(3 + HighwayFeedback.BEAT_SECONDS / 2)).toBeCloseTo(0.5, 4);
    expect(retour.beatPulse(3 + HighwayFeedback.BEAT_SECONDS)).toBeCloseTo(0, 6);
    expect(retourNeuf().beatPulse(0), "pas de pulsation avant le premier temps").toBe(0);
  });

  it("l'Euphoria et le Rewind sont relayés", () => {
    const retour = retourNeuf();
    retour.update([], 0, true, false, 0);
    expect(retour.euphoria).toBe(true);
    expect(retour.rewinding).toBe(false);
    retour.update([], 0, false, true, 0.1);
    expect(retour.euphoria).toBe(false);
    expect(retour.rewinding).toBe(true);
  });

  it("un appui en trop ne change aucune Note", () => {
    const retour = retourNeuf();
    juger(retour, 1, { kind: "stray", noteIndex: -1 });
    for (let i = 0; i < NOTES.length; i++) {
      expect(retour.look(i).visible && retour.look(i).glow === 1).toBe(true);
    }
  });

  describe("un geste du Crossfader ne touche aucune Lane", () => {
    const LANES = ["green", "red", "blue"] as const;
    const GESTES = [
      ...(["green", "centre", "blue"] as const).map((cible) => ({ nom: `crossfade ${cible}`, geste: crossfade(T, cible) })),
      ...(["green", "centre", "blue"] as const).map((cible) => ({ nom: `spike ${cible}`, geste: spike(T, 2 * T, cible) })),
    ];

    it.each(GESTES)("$nom réussi : la Note disparaît, sans coup ni éclat sur un Fil", ({ geste }) => {
      const retour = new HighwayFeedback([geste]);

      juger(retour, 1, jugement("perfect", 0));

      expect(retour.look(0).visible).toBe(false);
      expect(retour.coups(1)).toEqual([]);
      for (const lane of LANES) {
        expect(retour.flash(lane, 1), lane).toBe(0);
        expect(retour.tenue(lane), lane).toBe(false);
      }
    });

    it.each(GESTES)("$nom manqué : la Note s'éteint avec un glitch, sans ternir de Fil", ({ geste }) => {
      const retour = new HighwayFeedback([geste]);

      juger(retour, 1, jugement("miss", 0));

      expect(retour.look(0).missed).toBe(true);
      expect(retour.glitch(1)).toBe(1);
      for (const lane of LANES) {
        expect(retour.terne(lane, 1), lane).toBe(0);
      }
    });

    it("un crossfade réussi laisse terni le Fil d'une Note ratée", () => {
      const retour = new HighwayFeedback([note("tap", T, T, { lane: "green" }), crossfade(T, "centre")]);

      juger(retour, 1, jugement("miss", 0), jugement("perfect", 1));

      expect(retour.terne("green", 1)).toBe(1);
    });
  });

  describe("Euphoria Phrase ratée (N7, #364)", () => {
    // Phrase 0 de 10 s à 11 s, phrase 2 de 12 s à 13 s, une Zone de scratch entre les deux.
    const ZONES = [
      zone("euphoria", 10 * T, 11 * T, "red"),
      zone("scratch", 11 * T, 12 * T, "green"),
      zone("euphoria", 12 * T, 13 * T, "red"),
    ];

    it("aucune phrase n'est ratée tant que le Judge ne le dit pas", () => {
      const retour = new HighwayFeedback(NOTES, ZONES);
      expect(retour.phraseRatee).toBe(-1);
      retour.phrase(false, 10 * T + T / 2);
      expect(retour.phraseRatee).toBe(-1);
    });

    it("retient la phrase en cours dès que le Judge la dit ratée, même après sa fin", () => {
      const retour = new HighwayFeedback(NOTES, ZONES);
      retour.phrase(true, 10 * T + T / 2);
      expect(retour.phraseRatee).toBe(0);
      // Le Judge repasse hors phrase : la phrase reste ratée jusqu'à sa sortie du highway.
      retour.phrase(false, 11 * T + T / 10);
      expect(retour.phraseRatee).toBe(0);
    });

    it("une nouvelle phrase ratée remplace la précédente", () => {
      const retour = new HighwayFeedback(NOTES, ZONES);
      retour.phrase(true, 10 * T + T / 2);
      retour.phrase(true, 12 * T + T / 2);
      expect(retour.phraseRatee).toBe(2);
    });
  });
});
