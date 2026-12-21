// Les Charts générés dans Chrome (ADR 0016) : le vrai Web Worker d'`AtelierCharts` et rro_page.wasm,
// sur une batterie synthétisée.

import { expect, test } from "@playwright/test";

test("le Worker génère les Charts, puis les refait au BPM corrigé", async ({ page }) => {
  await page.goto("/banc.html");
  const r = await page.evaluate(async () => {
    const chemins = ["/src/import/atelier-charts.ts", "/src/partie/juge-page.ts"];
    const [{ AtelierCharts }, { JugePage }] = await Promise.all(chemins.map((c) => import(/* @vite-ignore */ c)));
    const atelier = await AtelierCharts.ouvrir(await JugePage.compiler("/rro_page.wasm"));
    const SR = 48_000;
    // 30 s à 120 BPM : un coup grave par temps, plus fort au premier de la mesure.
    const red = () => {
      const pcm = new Float32Array(30 * SR);
      for (let t = 0; t < 58; t++) {
        for (let i = 0; i < SR / 8; i++) {
          pcm[t * (SR / 2) + SR / 10 + i] = (t % 4 ? 0.4 : 0.8) * Math.exp(-i / 2000) * Math.sin((2 * Math.PI * 60 * i) / SR);
        }
      }
      return pcm;
    };
    for (const lane of [0, 1]) {
      await atelier.ajouterStem(lane, new Float32Array(30 * SR), new Float32Array(30 * SR));
    }
    const gauche = red();
    await atelier.ajouterStem(2, gauche, red());
    const premier = await atelier.analyser();
    const refus = await atelier.changerBpm(5).then(
      () => "",
      (e: Error & { code?: string }) => e.code,
    );
    const corrige = await atelier.changerBpm(90);
    atelier.fermer();
    return {
      transferes: gauche.length,
      bpm: premier.bpm,
      difficultes: Object.keys(premier.charts),
      refus,
      corrige: corrige.bpm,
    };
  });
  expect(r.transferes).toBe(0);
  expect(r.bpm).toBeCloseTo(120, 0);
  expect(r.difficultes).toEqual(["beginner", "easy", "medium", "hard", "expert"]);
  expect(r.refus).toBe("BpmInvalide");
  expect(r.corrige).toBe(90);
});
