// Le Chart généré par rro_page.wasm (ADR 0016), sur une batterie synthétisée. Les règles de
// génération sont vérifiées en Rust (engine/rro-import) : ici, le passage des Stems, du BPM, des
// Charts et des erreurs.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GenerateurCharts } from "../../src/import/generateur-charts";
import { DIFFICULTES } from "../../src/moteur/chargement";
import { ErreurPage, JugePage } from "../../src/partie/juge-page";

const module = new WebAssembly.Module(
  readFileSync(new URL("../../../target/wasm32-unknown-unknown/release/rro_page.wasm", import.meta.url)),
);

const SR = 48_000;
const SECONDES = 30;

/** Un coup grave par temps à 120 BPM, plus fort au premier temps de la mesure. */
function batterie(): Float32Array {
  const pcm = new Float32Array(SECONDES * SR);
  for (let temps = 0; temps < SECONDES * 2 - 2; temps++) {
    const debut = temps * (SR / 2) + SR / 10;
    for (let i = 0; i < SR / 8 && debut + i < pcm.length; i++) {
      pcm[debut + i] = (temps % 4 === 0 ? 0.8 : 0.4) * Math.exp(-i / 2000) * Math.sin((2 * Math.PI * 60 * i) / SR);
    }
  }
  return pcm;
}

function avecStems(red: Float32Array): GenerateurCharts {
  const generateur = GenerateurCharts.creer(module);
  const silence = new Float32Array(red.length);
  generateur.ajouterStem(0, silence, silence);
  generateur.ajouterStem(1, silence, silence);
  generateur.ajouterStem(2, red, red);
  return generateur;
}

function code(f: () => unknown): string {
  try {
    f();
  } catch (e) {
    if (e instanceof ErreurPage) {
      return e.code;
    }
    throw e;
  }
  return "";
}

describe("GenerateurCharts", () => {
  it("donne un Chart par Difficulté, que le Judge accepte", () => {
    const generateur = avecStems(batterie());
    generateur.analyser();
    expect(generateur.bpm).toBeCloseTo(120, 0);
    expect(generateur.tempoInstable).toBe(false);
    const charts = generateur.charts();
    expect(Object.keys(charts)).toEqual([...DIFFICULTES]);
    DIFFICULTES.forEach((nom, i) => {
      expect(() => JugePage.creer(module, new TextEncoder().encode(charts[nom]), i + 1, SECONDES * SR)).not.toThrow();
    });
  });

  it("refait la grille au BPM imposé", () => {
    const generateur = avecStems(batterie());
    generateur.analyser();
    generateur.changerBpm(90);
    expect(generateur.bpm).toBe(90);
    expect(JSON.parse(generateur.charts().easy).markers[0].beat_us).toBe(666_667);
  });

  it("sans tempo, garde les Stems pour une analyse au BPM imposé", () => {
    const generateur = avecStems(new Float32Array(SECONDES * SR));
    expect(code(() => generateur.analyser())).toBe("TempoIntrouvable");
    generateur.analyser(128);
    expect(generateur.bpm).toBe(128);
  });

  it("refuse un BPM hors bornes, y compris 0", () => {
    const generateur = avecStems(batterie());
    expect(code(() => generateur.analyser(0))).toBe("BpmInvalide");
    expect(code(() => generateur.changerBpm(120))).toBe("AnalyseAbsente");
  });
});
