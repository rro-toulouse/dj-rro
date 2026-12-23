// La netteté du Highway pendant une Partie (« Sharpness », CONTEXT.md) : le bord d'un Fil oblique, lu dans
// l'image d'une démonstration figée, et les échantillons MSAA que chaque niveau demande à la carte.
// WebGL logiciel, comme les images de référence : SwiftShader n'offre que 4 échantillons, donc le niveau
// moyen se vérifie sur ce qu'il demande, pas sur son image.

import { expect, type Page, test } from "@playwright/test";

test.use({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
  launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
});

/** À 8,25 s, le Fil bleu traverse seul cette zone, en biais. */
const FIL = { x: 750, y: 420, width: 110, height: 80 };

declare global {
  interface Window {
    /** Les échantillons de chaque tampon MSAA demandé. */
    echantillons: number[];
  }
}

async function ouvrir(page: Page, reglage: string): Promise<void> {
  await page.addInitScript(() => {
    window.echantillons = [];
    const p = WebGL2RenderingContext.prototype;
    const origine = p.renderbufferStorageMultisample;
    p.renderbufferStorageMultisample = function (cible, n, ...suite) {
      window.echantillons.push(n);
      origine.call(this, cible, n, ...suite);
    };
  });
  await page.goto(`/?instant=8.25&test${reglage}`);
  await expect.poll(async () => Number(await page.getByTestId("notes-rendues").textContent()), { timeout: 30_000 }).toBeGreaterThan(0);
}

/** La part des lignes de pixels où le Fil a un bord fondu : un pixel entre 20 et 80 % de son éclat. */
async function bordsFondus(page: Page): Promise<number> {
  const png = (await page.screenshot({ clip: FIL })).toString("base64");
  return page.evaluate(async (donnees) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${donnees}`)).blob());
    const contexte = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    contexte.drawImage(image, 0, 0);
    const { data } = contexte.getImageData(0, 0, image.width, image.height);
    let fondues = 0;
    for (let y = 0; y < image.height; y++) {
      const bleus = Array.from({ length: image.width }, (_, x) => data[4 * (y * image.width + x) + 2]);
      const fond = Math.min(...bleus);
      const fil = Math.max(...bleus);
      if (fil - fond < 50) throw new Error(`no Wire on row ${y}`);
      fondues += bleus.some((b) => b > fond + 0.2 * (fil - fond) && b < fond + 0.8 * (fil - fond)) ? 1 : 0;
    }
    return fondues / image.height;
  }, png);
}

test("en netteté basse, le bord d'un Fil oblique est crénelé", async ({ page }) => {
  await ouvrir(page, "&nettete=basse");
  expect(await bordsFondus(page)).toBeLessThan(0.05);
  expect(await page.evaluate(() => window.echantillons)).toEqual([]);
});

test("en netteté haute, celle de la démonstration, le bord d'un Fil oblique est fondu", async ({ page }) => {
  await ouvrir(page, "");
  expect(await bordsFondus(page)).toBeGreaterThan(0.6);
  expect(new Set(await page.evaluate(() => window.echantillons))).toEqual(new Set([4]));
});

test("la netteté moyenne demande 2 échantillons", async ({ page }) => {
  await ouvrir(page, "&nettete=moyenne");
  expect(new Set(await page.evaluate(() => window.echantillons))).toEqual(new Set([2]));
});
