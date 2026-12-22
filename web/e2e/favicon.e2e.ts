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

test("l'icône d'onglet est la version claire du logo : du blanc sur fond transparent", async ({ page }) => {
  await page.goto("/404.html");
  const pixels = await page.evaluate(async () => {
    const img = new Image();
    img.src = document.querySelector<HTMLLinkElement>('head link[rel="icon"]')!.href;
    await img.decode();
    const toile = document.createElement("canvas");
    toile.width = toile.height = 64;
    const ctx = toile.getContext("2d")!;
    ctx.drawImage(img, 0, 0, 64, 64);
    const { data } = ctx.getImageData(0, 0, 64, 64);
    let transparents = 0;
    let blancs = 0;
    let colores = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! === 0) transparents++;
      // Sous une faible opacité, le canvas arrondit les couleurs : seuls les pixels pleins comptent.
      else if (data[i + 3]! > 200) {
        if (Math.min(data[i]!, data[i + 1]!, data[i + 2]!) > 250) blancs++;
        else colores++;
      }
    }
    return { transparents, blancs, colores };
  });
  expect(pixels.colores).toBe(0);
  expect(pixels.blancs).toBeGreaterThan(200);
  expect(pixels.transparents).toBeGreaterThan(1000);
});
