// Le métronome de la vérification d'un Import (#12) : ses clics tombent sur la Beat Grid du Chart.

import { describe, expect, it } from "vitest";
import { instantsDesClics, jouerExtrait } from "../../src/import/metronome";

const chart = (start_us: number, beat_us: number) =>
  JSON.stringify({ format: 1, markers: [{ type: "tempo", start_us, beat_us }, { type: "section", start_us, name: "Intro" }], notes: [], zones: [] });

describe("instantsDesClics", () => {
  it("suit la Beat Grid, le premier temps de la mesure marqué", () => {
    expect(instantsDesClics(chart(1_000_000, 500_000), 10, 2.1)).toEqual([
      { t: 0, fort: false },
      { t: 0.5, fort: false },
      { t: 1, fort: true },
      { t: 1.5, fort: false },
      { t: 2, fort: false },
    ]);
  });

  it("prolonge la grille avant le premier Marker, et la décale de sa phase", () => {
    const clics = instantsDesClics(chart(1_250_000, 500_000), 0, 1.5);
    expect(clics.map((c) => c.t)).toEqual([0.25, 0.75, 1.25]);
    expect(clics.map((c) => c.fort)).toEqual([false, false, true]);
  });
});

describe("jouerExtrait", () => {
  it("programme l'extrait et ses clics sur la même horloge, et s'arrête", () => {
    const departs: number[] = [];
    let arretes = 0;
    const noeud = () => ({
      connect: (vers: unknown) => vers,
      start: (quand: number) => departs.push(quand),
      stop: () => arretes++,
      frequency: { value: 0 },
      gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      buffer: null as unknown,
    });
    const contexte = {
      currentTime: 5,
      destination: {},
      createBuffer: () => ({ copyToChannel: () => {} }),
      createBufferSource: noeud,
      createOscillator: noeud,
      createGain: noeud,
    } as unknown as AudioContext;
    const extrait = { debut: 0, gauche: new Float32Array(48_000), droite: new Float32Array(48_000) };

    const arreter = jouerExtrait(contexte, extrait, chart(250_000, 500_000));

    const [source, ...clics] = departs;
    expect(clics.map((c) => Math.round((c - source) * 1000) / 1000)).toEqual([0.25, 0.75]);
    arreter();
    expect(arretes).toBeGreaterThanOrEqual(3);
  });
});
