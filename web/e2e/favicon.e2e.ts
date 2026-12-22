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

// La version claire du logo sur un navigateur sombre, la version foncée sur un navigateur clair.
for (const { theme, couleur } of [
  { theme: "dark", couleur: [0xff, 0xff, 0xff] },
  { theme: "light", couleur: [0x14, 0x11, 0x1f] },
] as const) {
  test(`l'icône d'onglet contraste avec un navigateur en thème ${theme}, sur fond transparent`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/404.html");
    const pixels = await page.evaluate(async (couleur) => {
      const img = new Image();
      img.src = document.querySelector<HTMLLinkElement>('head link[rel="icon"]')!.href;
      await img.decode();
      const toile = document.createElement("canvas");
      toile.width = toile.height = 64;
      const ctx = toile.getContext("2d")!;
      ctx.drawImage(img, 0, 0, 64, 64);
      const { data } = ctx.getImageData(0, 0, 64, 64);
      let transparents = 0;
      let attendus = 0;
      let autres = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! === 0) transparents++;
        // Sous une faible opacité, le canvas arrondit les couleurs : seuls les pixels pleins comptent.
        else if (data[i + 3]! > 200) {
          if (couleur.every((c, k) => Math.abs(data[i + k]! - c) <= 4)) attendus++;
          else autres++;
        }
      }
      return { transparents, attendus, autres };
    }, couleur);
    expect(pixels.autres).toBe(0);
    expect(pixels.attendus).toBeGreaterThan(200);
    expect(pixels.transparents).toBeGreaterThan(1000);
  });
}
