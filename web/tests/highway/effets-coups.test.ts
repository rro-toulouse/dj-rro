// Les états des effets de coup (ADR 0022), d'après les jugements du Judge : coups récents, Note
// tenue, Fil terni et glitch après une Note ratée.

import { describe, expect, it } from "vitest";
import { HighwayFeedback, type JudgeResult, type JudgeResultKind } from "../../src/highway/highway-feedback";
import { note, T } from "./aide";

const NOTES = [
  note("tap", T, T, { lane: "green" }), // 0 : tap
  note("tap", 2 * T, 3 * T, { lane: "blue" }), // 1 : Note tenue
  note("tap", 4 * T, 4 * T, { lane: "red" }), // 2 : tap
];

function juger(retour: HighwayFeedback, t: number, kind: JudgeResultKind, noteIndex: number): void {
  const r: JudgeResult = { kind, noteIndex };
  retour.update([r], 0, false, false, t);
}

describe("Coup réussi", () => {
  it("il est retenu avec sa Lane, sa Note et son âge, puis oublié", () => {
    const retour = new HighwayFeedback(NOTES);
    juger(retour, 10, "perfect", 0);

    expect(retour.coups(10.1)).toEqual([{ lane: "green", note: 0, age: expect.closeTo(0.1, 6) }]);
    expect(retour.coups(10 + HighwayFeedback.COUP_SECONDS)).toEqual([]);
  });

  it("le début et la fin d'une Note tenue sont chacun un coup", () => {
    const retour = new HighwayFeedback(NOTES);
    juger(retour, 1, "good", 1);
    juger(retour, 1.2, "hold-complete", 1);

    expect(retour.coups(1.3).map((c) => c.note)).toEqual([1, 1]);
  });

  it("un appui en trop ne fait rien", () => {
    const retour = new HighwayFeedback(NOTES);
    juger(retour, 1, "stray", -1);

    expect(retour.coups(1)).toEqual([]);
    expect(retour.terne("green", 1)).toBe(0);
  });
});

describe("Note tenue", () => {
  it("sa Lane est tenue du début à la fin", () => {
    const retour = new HighwayFeedback(NOTES);
    expect(retour.tenue("blue")).toBe(false);
    juger(retour, 1, "perfect", 1);
    expect(retour.tenue("blue")).toBe(true);
    expect(retour.tenue("green")).toBe(false);
    juger(retour, 3, "hold-complete", 1);
    expect(retour.tenue("blue")).toBe(false);
  });

  it("cassée, elle n'est plus tenue", () => {
    const retour = new HighwayFeedback(NOTES);
    juger(retour, 1, "perfect", 1);
    juger(retour, 1.5, "hold-broken", 1);

    expect(retour.tenue("blue")).toBe(false);
  });
});

describe("Note ratée", () => {
  it("le Fil de sa Lane se ternit puis se ravive, avec un glitch court", () => {
    const retour = new HighwayFeedback(NOTES);
    juger(retour, 5, "miss", 2);

    expect(retour.terne("red", 5)).toBeCloseTo(1, 6);
    expect(retour.terne("red", 5.4)).toBeLessThan(0.5);
    expect(retour.terne("red", 8)).toBe(0);
    expect(retour.terne("green", 5)).toBe(0);
    expect(retour.glitch(5)).toBeGreaterThan(0);
    expect(retour.glitch(5 + HighwayFeedback.GLITCH_SECONDS)).toBeCloseTo(0, 6);
  });

  it("un coup réussi sur la Lane ravive son Fil", () => {
    const retour = new HighwayFeedback(NOTES);
    juger(retour, 5, "miss", 2);
    juger(retour, 5.1, "perfect", 2);

    expect(retour.terne("red", 5.1)).toBe(0);
  });
});
