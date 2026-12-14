// Seam : mesurerTaps, le calcul de la calibration de la latence (PRD M14, ticket 5) :
// l'offset est l'écart moyen entre chaque tap et le temps le plus proche, valeurs aberrantes
// écartées.

import { describe, expect, it } from "vitest";
import { type MesureTaps, mesurerTaps, MINIMUM_TAPS } from "../src/calibration/taps";

const PERIODE = 0.5; // 120 BPM

function temps(n: number, debut = 1.0): number[] {
  return Array.from({ length: n }, (_, i) => debut + i * PERIODE);
}

function mesure(lesTemps: readonly number[], taps: readonly number[]): MesureTaps {
  const m = mesurerTaps(lesTemps, taps);
  if (m === null) {
    throw new Error("une mesure était attendue");
  }
  return m;
}

describe("mesurerTaps", () => {
  it("des taps sur les temps donnent un offset nul", () => {
    const t = temps(8);
    expect(mesure(t, t)).toEqual({ offsetUs: 0, tapsGardes: 8, tapsEcartes: 0 });
  });

  it("des taps en retard donnent un offset positif", () => {
    const t = temps(8);
    // Retards de 28 à 32 ms : 30 ms en moyenne.
    const ecarts = [0.028, 0.032, 0.03, 0.029, 0.031, 0.03, 0.028, 0.032];
    expect(
      mesure(
        t,
        t.map((x, i) => x + ecarts[i]),
      ).offsetUs,
    ).toBe(30_000);
  });

  it("des taps en avance donnent un offset négatif", () => {
    const t = temps(8);
    const m = mesure(
      t,
      t.map((x) => x - 0.02),
    );
    expect(m.offsetUs).toBe(-20_000);
    // Le tap avant le premier temps se mesure sur celui-ci.
    expect(m.tapsGardes).toBe(8);
  });

  it("un tap plus proche du temps suivant se mesure sur celui-ci", () => {
    // 0,4 s après un temps = 0,1 s avant le suivant.
    const t = temps(6);
    expect(
      mesure(
        t,
        t.slice(1).map((x) => x - 0.1),
      ).offsetUs,
    ).toBe(-100_000);
  });

  it("les valeurs aberrantes sont écartées", () => {
    const t = temps(10);
    const taps = t.map((x) => x + 0.04);
    taps[3] = t[3] + 0.2; // tap raté
    taps[7] = t[7] - 0.15; // tap anticipé
    expect(mesure(t, taps)).toEqual({ offsetUs: 40_000, tapsGardes: 8, tapsEcartes: 2 });
  });

  it("un écart proche de la médiane est gardé même si la dispersion est nulle", () => {
    // Sept taps identiques (MAD nulle) et un à 4 ms : sous la tolérance minimale de 5 ms.
    const t = temps(8);
    const taps = t.map((x) => x + 0.01);
    taps[5] = t[5] + 0.014;
    const m = mesure(t, taps);
    expect(m.tapsGardes).toBe(8);
    expect(m.offsetUs).toBe(10_500);
  });

  it("la tolérance suit la dispersion des taps", () => {
    // Écarts de 40, 50 et 60 ms : médiane 50 ms, MAD 10 ms, tolérance 30 ms ; 75 ms est gardé,
    // 90 ms non.
    const t = temps(11);
    const ecarts = [0.04, 0.05, 0.06, 0.04, 0.05, 0.06, 0.04, 0.05, 0.06, 0.075, 0.09];
    expect(
      mesure(
        t,
        t.map((x, i) => x + ecarts[i]),
      ),
    ).toEqual({ offsetUs: 52_500, tapsGardes: 10, tapsEcartes: 1 });
  });

  it("un écart pile à la tolérance est gardé", () => {
    // a = 2^-7 s, exact en binaire : médiane 0, MAD a, tolérance 3a ; le tap à 3a est gardé.
    const a = 1 / 128;
    const t = temps(8);
    const ecarts = [-a, -a, 0, 0, 0, a, a, 3 * a];
    const m = mesure(
      t,
      t.map((x, i) => x + ecarts[i]),
    );
    expect(m.tapsGardes).toBe(8);
    expect(m.offsetUs).toBe(2_930);
  });

  it("sur un nombre pair de taps, la médiane est la moyenne des deux du milieu", () => {
    // Médiane (12 + 19) / 2 = 15,5 ms, MAD 5,5 ms, tolérance 16,5 ms : les trois taps à 34 ms
    // sont écartés. Une médiane prise d'un seul côté garderait 8 ou 4 taps.
    const t = temps(8);
    const ecarts = [0.01, 0.01, 0.01, 0.012, 0.019, 0.034, 0.034, 0.034];
    const m = mesure(
      t,
      t.map((x, i) => x + ecarts[i]),
    );
    expect(m.tapsGardes).toBe(5);
    expect(m.offsetUs).toBe(12_200);
  });

  it("un tap à plus d'une demi-période est écarté, même dans la tolérance", () => {
    // Taps à ±120 ms : MAD 120 ms, tolérance 360 ms. Deux taps à 300 ms avant le premier temps et
    // après le dernier restent dans la tolérance, mais à plus d'une demi-période.
    const t = temps(8);
    const taps = t.map((x, i) => x + (i % 2 === 0 ? -0.12 : 0.12));
    taps.push(t[0] - 0.3, t[7] + 0.3);
    expect(mesure(t, taps)).toEqual({ offsetUs: 0, tapsGardes: 8, tapsEcartes: 2 });
  });

  it("des taps tous hors des temps ne donnent pas de résultat", () => {
    expect(mesurerTaps(temps(4), [-10, -9, 50, 60, 70])).toBeNull();
  });

  it("les taps hors des temps sont écartés", () => {
    // Un tap bien avant le premier temps et un bien après le dernier : plus d'une demi-période du
    // temps le plus proche.
    const t = temps(6);
    const taps = [t[0] - 2, ...t.map((x) => x + 0.01), t[5] + 3];
    expect(mesure(t, taps)).toEqual({ offsetUs: 10_000, tapsGardes: 6, tapsEcartes: 2 });
  });

  it("l'ordre des temps et des taps ne compte pas", () => {
    const t = temps(6);
    const taps = t.map((x) => x + 0.025).reverse();
    const melanges = [t[3], t[0], t[5], t[1], t[4], t[2]];
    expect(mesure(melanges, taps).offsetUs).toBe(25_000);
  });

  it("ne modifie pas les tableaux reçus", () => {
    const melanges = [3, 1, 2, 1.5, 2.5];
    const taps = [2.5, 1, 1.5, 2, 3];
    mesurerTaps(melanges, taps);
    expect(melanges).toEqual([3, 1, 2, 1.5, 2.5]);
    expect(taps).toEqual([2.5, 1, 1.5, 2, 3]);
  });

  it("trop peu de taps ne donnent pas de résultat", () => {
    const t = temps(8);
    expect(mesurerTaps(t, t.slice(0, MINIMUM_TAPS - 1))).toBeNull();
    expect(mesurerTaps(t, t.slice(0, MINIMUM_TAPS))).not.toBeNull();
  });

  it("trop peu de taps gardés ne donnent pas de résultat", () => {
    // Quatre taps, dont un écarté : il en reste trois.
    const t = temps(8);
    expect(mesurerTaps(t, [t[0], t[1], t[2], t[3] + 0.2])).toBeNull();
  });

  it("sans temps, il n'y a pas de résultat", () => {
    const taps = temps(8);
    expect(mesurerTaps([], taps)).toBeNull();
    expect(mesurerTaps([1.0], taps)).toBeNull();
  });
});
