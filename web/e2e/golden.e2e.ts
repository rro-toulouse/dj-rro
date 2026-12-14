// Preuve de fin du PRD M12 (ticket 5) : l'AudioWorklet rend les 11 scénarios golden comme le
// moteur natif. Pour chacun, le Mix est chargé par la route /golden/ du serveur de dev, le script
// est mis dans la file des commandes avant startRendering(), et un OfflineAudioContext à 48 kHz
// rend la durée du golden. Le rendu est écrit en WAV et comparé par `rro-cli golden-compare` :
// la tolérance n'a qu'une implémentation (CA-2). La mémoire du WASM ne doit pas grandir pendant
// le rendu (CA-3) et la page doit être isolée (CA-4).

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { framesDuWav, ecrireWav } from "./wav";
import { messagesDuScript } from "./script";
import type { ScenarioGolden } from "./rendu";

const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));
const module = new WebAssembly.Module(
  readFileSync(new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url)),
);

const EXPERT = 5;
/** Scénario, Mix et Difficulté : ceux de engine/rro-web/tests/golden.rs. */
const SCENARIOS: [string, string, number][] = [
  ["play-to-end", "sinus-3-lanes", 0],
  ["crossfade", "sinus-3-lanes", 0],
  ["crossfade-override", "sinus-3-lanes", 0],
  ["transport", "sinus-3-lanes", 0],
  ["euphoria", "chart", EXPERT],
  ["rewind", "chart", EXPERT],
  ["scratch", "scratch", EXPERT],
  ["fx-filter", "fx", EXPERT],
  ["fx-beatroll", "fx", EXPERT],
  ["fx-delay", "fx", EXPERT],
  ["sampler", "fx", EXPERT],
];

test("la page est isolée (CA-4)", async ({ page }) => {
  await page.goto("/banc.html");

  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
});

for (const [scenario, mix, difficulte] of SCENARIOS) {
  test(`le rendu de l'AudioWorklet est égal au golden ${scenario} (CA-2, CA-3)`, async ({ page }, info) => {
    // play-to-end n'a pas de script : Play, puis jusqu'à la fin.
    const json =
      scenario === "play-to-end"
        ? '[{"at": 0, "cmd": "play"}]'
        : readFileSync(golden(`${scenario}/script.json`), "utf8");
    const attendu = golden(`${scenario}/expected.wav`);
    const args: ScenarioGolden = {
      mix: `mixes/${mix}/`,
      difficulte,
      commandes: Array.from(messagesDuScript(module, json)),
      frames: framesDuWav(readFileSync(attendu)),
    };
    await page.goto("/banc.html");

    const rendu = await page.evaluate(async (a) => {
      const chemin = "/e2e/rendu.ts";
      const harnais = (await import(/* @vite-ignore */ chemin)) as typeof import("./rendu");
      return harnais.rendreGolden(a);
    }, args);

    expect(rendu.refusees, "commandes refusées par la file").toBe(0);
    expect(rendu.memoireApres, "mémoire du WASM pendant le rendu").toBe(rendu.memoireAvant);
    const sortie = info.outputPath(`${scenario}.wav`);
    ecrireWav(sortie, Buffer.from(rendu.pcm, "base64"));
    const comparaison = spawnSync(
      "cargo",
      ["run", "-q", "--locked", "-p", "rro-cli", "--", "golden-compare", attendu, sortie],
      { encoding: "utf8" },
    );
    expect(comparaison.status, comparaison.stderr).toBe(0);
  });
}
