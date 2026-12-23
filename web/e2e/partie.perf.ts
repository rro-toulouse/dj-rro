// Mesure de performance (PRD M14, CA-5) : une Partie scriptée de 60 s sur le Mix de 64 s de
// `gen-test-mix perf`, en 1080p puis en 4K, lue dans l'overlay de debug (`?debug` : p50, p99 et
// frames au-delà de 16,7 ms). Cible en 1080p : 60 images par seconde et un p99 sous 16,7 ms ; en
// 4K, la mesure est seulement consignée. La netteté est forcée en haute, sans quoi une baisse
// cacherait que ce niveau est trop lourd ; les effets, eux, peuvent baisser : le nombre d'étapes
// lâchées est consigné. Les mesures sont écrites dans test-results/perf.json et affichées en fin de
// run, à recopier dans la PR.
//
// `npm run perf`, depuis web/ : Chrome s'ouvre ; ne pas le masquer ni le réduire pendant la
// mesure (un onglet caché ralentit requestAnimationFrame).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { SEUIL_MS } from "../src/jeu/mesure-frames";
import { lireOverlay, type MesureOverlay } from "./overlay";
import { entreesDuScript } from "./script";
import { importerDossier } from "./dossier";

const MIX = fileURLToPath(new URL("../../target/mix-perf", import.meta.url));
const MESURE_MS = 60_000;
const module = new WebAssembly.Module(
  readFileSync(new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url)),
);

const RESOLUTIONS = [
  { nom: "1080p", width: 1920, height: 1080, cible: true },
  { nom: "4K", width: 3840, height: 2160, cible: false },
];

interface Mesure extends MesureOverlay {
  resolution: string;
  /** Images par seconde sur la mesure. */
  fps: number;
  score: number;
}

const mesures: Mesure[] = [];

for (const { nom, width, height, cible } of RESOLUTIONS) {
  test(`Partie scriptée de 60 s en ${nom}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?test&debug&nettete=haute");
    await importerDossier(page, MIX);
    await expect(page.getByRole("button", { pressed: true }).getByTestId("titre")).toHaveText("Perf");
    await page.getByRole("button", { name: "Jouer" }).click();
    await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
    const entrees = entreesDuScript(module, readFileSync(`${MIX}/script.json`, "utf8"));
    expect(await page.evaluate((mots) => window.rroJeu!.scripter(mots), entrees)).toBe(0);

    // La mesure comprend l'Euphoria, le moment le plus cher : le multiplicateur x8 la dit active.
    const debut = Date.now();
    await expect(page.getByTestId("multiplicateur"), "Euphoria").toHaveText("x8", { timeout: 30_000 });
    await page.waitForTimeout(MESURE_MS - (Date.now() - debut));
    const overlay = lireOverlay((await page.getByTestId("debug").textContent()) ?? "");
    const mesure: Mesure = {
      resolution: `${nom} (${width} × ${height})`,
      ...overlay,
      fps: Math.round((overlay.frames / MESURE_MS) * 1000 * 10) / 10,
      score: Number((await page.getByTestId("score").textContent())?.replace(/\s/g, "")),
    };
    mesures.push(mesure);
    console.log(JSON.stringify(mesure));
    await expect(page.getByTestId("fin")).toBeHidden();
    if (cible) {
      expect.soft(mesure.fps, "60 images par seconde").toBeGreaterThanOrEqual(59);
      expect.soft(mesure.p99, `p99 sous ${SEUIL_MS} ms`).toBeLessThan(SEUIL_MS);
    }
  });
}

test.afterAll(() => {
  mkdirSync("test-results", { recursive: true });
  writeFileSync("test-results/perf.json", `${JSON.stringify(mesures, null, 2)}\n`);
  console.log("\n| Résolution | images/s | p50 (ms) | p99 (ms) | > 16,7 ms | Engine Events jetés | Étapes lâchées |");
  console.log("|---|---|---|---|---|---|---|");
  for (const m of mesures) {
    console.log(`| ${m.resolution} | ${m.fps} | ${m.p50} | ${m.p99} | ${m.auDela} / ${m.frames} | ${m.jetes} | ${m.baisses} |`);
  }
});
