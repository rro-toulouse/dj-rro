// Quand l'Extrait se décode et se tait (ADR 0021). Le son lui-même est vérifié dans Chrome
// (e2e/signal.e2e.ts) : ici, un faux décodeur et un AudioContext qui ne fait que compter.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canalExtrait, departExtrait, LecteurExtrait, POSE } from "../../src/signal/lecteur-extrait";

class Noeud {
  gain = { value: 1, setValueAtTime: () => {}, linearRampToValueAtTime: () => {} };
  connect(): void {}
  disconnect(): void {}
  start(): void {}
  stop(): void {}
  getFloatTimeDomainData(t: Float32Array): void {
    t.fill(0.5);
  }
}

function lecteur() {
  const decodes: string[] = [];
  const contexte = { currentTime: 0, destination: {}, resume: vi.fn(async () => {}), suspend: vi.fn(async () => {}) };
  const l = new LecteurExtrait({
    fichiers: async (e) => new Map([[e, new Blob()]]),
    contexte: () => contexte as unknown as AudioContext,
    decoder: async (_, fichiers) => {
      decodes.push([...fichiers.keys()][0]);
      return [{}, {}, {}] as AudioBuffer[];
    },
  });
  return { l, decodes, contexte };
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const n of ["GainNode", "AnalyserNode", "AudioBufferSourceNode"]) vi.stubGlobal(n, Noeud);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("LecteurExtrait", () => {
  it("défiler vite ne décode que le Mix où l'on s'arrête", async () => {
    const { l, decodes } = lecteur();
    l.activer();
    for (const e of ["a", "b", "c"]) {
      l.vouloir(e);
      await vi.advanceTimersByTimeAsync(POSE / 2);
    }
    await vi.advanceTimersByTimeAsync(POSE);
    expect(decodes).toEqual(["c"]);
    expect(l.joue).toBe("c");
    expect(l.lire()[0][0]).toBe(0.5);
  });

  it("attend le premier geste du joueur", async () => {
    const { l, decodes } = lecteur();
    l.vouloir("a");
    await vi.advanceTimersByTimeAsync(10 * POSE);
    expect(decodes).toEqual([]);
    l.activer();
    await vi.advanceTimersByTimeAsync(POSE);
    expect(l.joue).toBe("a");
  });

  it("se tait tout de suite, puis rend la sortie son", async () => {
    const { l, contexte } = lecteur();
    l.activer();
    l.vouloir("a");
    await vi.advanceTimersByTimeAsync(POSE);
    l.vouloir(null);
    expect(l.joue).toBeNull();
    expect(l.lire()[0][0]).toBe(0);
    await vi.advanceTimersByTimeAsync(POSE);
    expect(contexte.suspend).toHaveBeenCalledOnce();
  });

  it("vouloir le même Mix à chaque frame ne le relance pas", async () => {
    const { l, decodes } = lecteur();
    l.activer();
    for (let i = 0; i < 100; i++) {
      l.vouloir("a");
      await vi.advanceTimersByTimeAsync(16);
    }
    expect(decodes).toEqual(["a"]);
  });
});

describe("le passage", () => {
  it("commence au tiers du Mix, ou au début d'un Mix court, et tient dans le Mix", () => {
    expect(departExtrait(180 * 48_000)).toBe(60 * 48_000);
    expect(departExtrait(4 * 48_000)).toBe(0);
    expect(departExtrait(24 * 48_000)).toBe(4 * 48_000);
  });

  it("commence et finit au silence : la boucle ne claque pas", () => {
    const c = canalExtrait(new Float32Array(200_000).fill(1), 10, 100_000);
    expect([c[0], c[99_999]]).toEqual([0, 0]);
    expect(c[50_000]).toBe(1);
  });
});
