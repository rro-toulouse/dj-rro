// L'icône d'onglet : chaque page déclare le d du logo, et le serveur l'envoie comme un SVG lisible.

import { expect, test } from "@playwright/test";

for (const chemin of ["/", "/calibration.html", "/banc.html", "/404.html"]) {
  test(`l'icône d'onglet de ${chemin} est un SVG que Chrome sait dessiner`, async ({ page, request }) => {
    await page.goto(chemin);
    const href = await page.locator('head link[rel="icon"]').getAttribute("href", { timeout: 5_000 });
    const reponse = await request.get(new URL(href!, page.url()).href);
    expect(reponse.headers()["content-type"]).toContain("image/svg+xml");
    const cotes = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }, href!);
    expect(cotes[0]).toBeGreaterThan(0);
    expect(cotes[0]).toBe(cotes[1]);
  });
}
