// Seam : les parties pures des horloges de l'écran de calibration (PRD M14, ticket 5) : l'instant où
// un clic planifié sur l'AudioContext est entendu, sur l'horloge des taps, la planification des
// temps et le son du clic. Le métronome et le flash eux-mêmes ne se vérifient qu'à l'oreille et à
// l'œil (manuel, ticket 6).

import { describe, expect, it } from "vitest";
import { clic, Flash, instantEntendu, Planificateur } from "../src/calibration/horloges";

describe("instantEntendu", () => {
  it("place le clic sur l'horloge des taps, latence de sortie ajoutée comme le moteur la retire", () => {
    // À performance.now() = 5 000 ms, l'AudioContext est à 10 s ; un clic à 10,6 s sort 0,6 s plus
    // tard, puis traverse baseLatency + outputLatency = 25 ms.
    const contexte = { currentTime: 10, baseLatency: 0.005, outputLatency: 0.02 };
    expect(instantEntendu(10.6, contexte, 5_000)).toBeCloseTo(5.625, 12);
  });

  it("sans latence annoncée, ne compte que l'avance du clic", () => {
    expect(instantEntendu(2.5, { currentTime: 2 }, 1_000)).toBeCloseTo(1.5, 12);
  });
});

describe("Planificateur", () => {
  it("rend les temps qui tombent avant l'horizon, une période à part", () => {
    const p = new Planificateur(1, 0.6, 0.2);
    expect(p.aPlanifier(0.5)).toEqual([]);
    expect(p.aPlanifier(0.85)).toEqual([1]);
    expect(p.aPlanifier(0.9)).toEqual([]);
    expect(p.aPlanifier(1.45)).toEqual([1.6]);
  });

  it("rattrape plusieurs temps après un retard", () => {
    const p = new Planificateur(1, 0.5, 0);
    expect(p.aPlanifier(2.2)).toEqual([1, 1.5, 2]);
    expect(p.aPlanifier(2.4)).toEqual([]);
  });
});

describe("Flash", () => {
  it("s'allume au premier frame dû, daté à l'instant de ce frame, puis s'éteint", () => {
    const flash = new Flash(2, 0.6, 0.08);
    expect(flash.tic(1.99)).toEqual({ allume: false, temps: null });
    expect(flash.tic(2.01)).toEqual({ allume: true, temps: 2.01 });
    expect(flash.tic(2.05)).toEqual({ allume: true, temps: null });
    expect(flash.tic(2.1)).toEqual({ allume: false, temps: null });
    expect(flash.tic(2.61)).toEqual({ allume: true, temps: 2.61 });
  });

  it("ne donne qu'un temps après un frame en retard de plusieurs périodes", () => {
    const flash = new Flash(2, 0.6, 0.08);
    expect(flash.tic(4)).toEqual({ allume: true, temps: 4 });
    expect(flash.tic(4.02)).toEqual({ allume: true, temps: null });
    expect(flash.tic(4.15)).toEqual({ allume: false, temps: null });
    // Les temps de 2,6, 3,2 et 3,8 s sont sautés : le suivant reste sur la grille, à 4,4 s.
    expect(flash.tic(4.21)).toEqual({ allume: false, temps: null });
    expect(flash.tic(4.41)).toEqual({ allume: true, temps: 4.41 });
  });
});

describe("clic", () => {
  it("dure 30 ms, part de zéro et décroît sous 0,8", () => {
    const son = clic(48_000);
    expect(son.length).toBe(1_440);
    expect(son[0]).toBe(0);
    expect(Math.max(...son.map(Math.abs))).toBeLessThanOrEqual(0.8);
    const debut = Math.max(...son.subarray(0, 240).map(Math.abs));
    const fin = Math.max(...son.subarray(1_200).map(Math.abs));
    expect(fin).toBeLessThan(debut / 20);
  });
});
