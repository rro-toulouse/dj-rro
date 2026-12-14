// CA-1 (PRD M17, ticket 1) : le golden sinus-3-lanes ré-encodé en Opus à 160 kbit/s
// (engine/tests/golden/mixes/opus/) se charge dans le moteur du navigateur. `decodeAudioData`
// retire le pre-skip : chaque Stem a la durée de son FLAC à l'échantillon près. Le rendu de
// l'AudioWorklet suit celui du FLAC avec un rapport signal sur bruit de plus de 20 dB, après
// alignement. Aucun WAV de référence n'intervient : la référence est le rendu du FLAC.

import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { messagesDuScript } from "./script";
import type { ScenarioGolden } from "./rendu";

const module = new WebAssembly.Module(
  readFileSync(new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url)),
);

const FRAMES = 4 * 48_000;
/** Décalage maximal cherché pour l'alignement, en frames. */
const DECALAGE_MAX = 1_000;

/** Le PCM stéréo entrelacé d'un rendu, depuis son base64. */
const pcm = (base64: string) => {
  const octets = Buffer.from(base64, "base64");
  return new Float32Array(octets.buffer, octets.byteOffset, octets.length / 4);
};

/** Le rapport signal sur bruit de `test` contre `reference`, en dB, décalé de `decalage` frames. */
function snr(reference: Float32Array, test: Float32Array, decalage: number): number {
  let signal = 0;
  let bruit = 0;
  for (let i = 2 * DECALAGE_MAX; i < reference.length - 2 * DECALAGE_MAX; i++) {
    const r = reference[i];
    const e = r - test[i + 2 * decalage];
    signal += r * r;
    bruit += e * e;
  }
  return 10 * Math.log10(signal / bruit);
}

test("CA-1 : chaque Stem Opus décodé a la durée de son FLAC, à l'échantillon près", async ({ page }) => {
  await page.goto("/banc.html");

  const durees = await page.evaluate(async () => {
    const contexte = new OfflineAudioContext({ numberOfChannels: 2, length: 1, sampleRate: 48_000 });
    const frames = async (chemin: string) =>
      (await contexte.decodeAudioData(await (await fetch(`/golden/mixes/${chemin}`)).arrayBuffer())).length;
    const lanes = ["green", "blue", "red"];
    return {
      flac: await Promise.all(lanes.map((l) => frames(`sinus-3-lanes/${l}.flac`))),
      opus: await Promise.all(lanes.map((l) => frames(`opus/sinus-3-lanes/${l}.opus`))),
    };
  });

  expect(durees.flac).toEqual([FRAMES, FRAMES, FRAMES]);
  expect(durees.opus).toEqual(durees.flac);
});

test("CA-1 : le rendu du Mix en Opus suit celui du FLAC, SNR > 20 dB après alignement", async ({ page }) => {
  const commandes = Array.from(messagesDuScript(module, '[{"at": 0, "cmd": "play"}]'));
  const scenario = (mix: string): ScenarioGolden => ({ mix, difficulte: 0, commandes, frames: FRAMES });
  await page.goto("/banc.html");

  const rendre = (s: ScenarioGolden) =>
    page.evaluate(async (a) => {
      const chemin = "/e2e/rendu.ts";
      const harnais = (await import(/* @vite-ignore */ chemin)) as typeof import("./rendu");
      return harnais.rendreGolden(a);
    }, s);
  const flac = pcm((await rendre(scenario("mixes/sinus-3-lanes/"))).pcm);
  const opus = pcm((await rendre(scenario("mixes/opus/sinus-3-lanes/"))).pcm);

  let meilleur = { decalage: 0, snr: -Infinity };
  for (let decalage = -DECALAGE_MAX; decalage <= DECALAGE_MAX; decalage++) {
    const s = snr(flac, opus, decalage);
    if (s > meilleur.snr) {
      meilleur = { decalage, snr: s };
    }
  }
  console.log(`Opus contre FLAC : ${meilleur.snr.toFixed(1)} dB, décalage ${meilleur.decalage} frames`);
  expect(meilleur.snr).toBeGreaterThan(20);
});
