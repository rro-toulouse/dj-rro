// La mesure des temps de frame de l'overlay de debug (PRD M14, ticket 4) : p50 et p99 sur la
// dernière minute, et frames au-delà de 16,7 ms depuis le début de la Partie.

import { describe, expect, it } from "vitest";
import { MesureFrames, SEUIL_MS } from "../../src/jeu/mesure-frames";

describe("MesureFrames", () => {
  it("n'a pas de mesure avant la première frame", () => {
    const m = new MesureFrames();
    expect(m.frames).toBe(0);
    expect(m.centile(0.5)).toBeNaN();
  });

  it("donne les centiles au rang le plus proche", () => {
    const m = new MesureFrames();
    for (let i = 100; i >= 1; i--) m.ajouter(i);
    expect(m.centile(0.5)).toBe(50);
    expect(m.centile(0.99)).toBe(99);
    expect(m.centile(1)).toBe(100);
  });

  it("compte les frames au-delà de 16,7 ms", () => {
    const m = new MesureFrames();
    for (const d of [16.6, SEUIL_MS, 16.8, 33.4, 8]) m.ajouter(d);
    expect(m.auDela).toBe(2);
    expect(m.frames).toBe(5);
  });

  it("calcule les centiles sur la fenêtre des dernières frames, et compte toutes les frames lentes", () => {
    const m = new MesureFrames(4);
    for (const d of [100, 100, 1, 2, 3, 4]) m.ajouter(d);
    expect(m.centile(1)).toBe(4);
    expect(m.auDela).toBe(2);
    expect(m.frames).toBe(6);
  });

  it("repart de zéro", () => {
    const m = new MesureFrames();
    m.ajouter(40);
    m.reinitialiser();
    expect([m.frames, m.auDela]).toEqual([0, 0]);
    expect(m.centile(0.5)).toBeNaN();
  });
});
