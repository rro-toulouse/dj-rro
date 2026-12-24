// La netteté du Highway pendant une Partie (« Sharpness », CONTEXT.md) : le bord d'un Fil oblique, lu dans
// l'image d'une démonstration figée, et les échantillons MSAA que chaque niveau demande à la carte.
// WebGL logiciel, comme les images de référence : SwiftShader n'offre que 4 échantillons, donc le niveau
// moyen se vérifie sur ce qu'il demande, pas sur son image.

import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { importerDossier } from "./dossier";
import { attendreReglage } from "./reglage-garde";

const MIX = fileURLToPath(new URL("../../engine/tests/golden/mixes/judge/taps", import.meta.url));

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

/** Note les échantillons que la page demande à la carte. */
async function espionner(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.echantillons = [];
    const p = WebGL2RenderingContext.prototype;
    const origine = p.renderbufferStorageMultisample;
    p.renderbufferStorageMultisample = function (cible, n, ...suite) {
      window.echantillons.push(n);
      origine.call(this, cible, n, ...suite);
    };
  });
}

/** Une vraie Partie, dont chaque frame dure au moins 30 ms : une machine trop lente. */
async function jouerAuRalenti(page: Page, reglage: string): Promise<void> {
  await espionner(page);
  await page.goto(`/?test&debug${reglage}`);
  await importerDossier(page, MIX);
  await jouer(page);
}

/** Joue le Mix choisi dans la Bibliothèque, au ralenti : seule l'attente ajoutée fait la durée des frames. */
async function jouer(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Jouer" }).click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => {
    // Rien ne se dessine plus : sans carte graphique, une machine chargée mettrait plus d'une seconde par
    // image, que la mesure ignore, et le Mix finirait avant une fenêtre de mesure complète.
    const p = WebGL2RenderingContext.prototype;
    for (const nom of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced", "blitFramebuffer"] as const) {
      p[nom] = () => {};
    }
    const suivante = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) =>
      suivante((t) => {
        const fin = performance.now() + 30;
        while (performance.now() < fin);
        f(t);
      });
  });
}

async function ouvrir(page: Page, reglage: string): Promise<void> {
  await espionner(page);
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

test("une Partie commence en netteté haute, puis baisse sur une machine lente", async ({ page }) => {
  await jouerAuRalenti(page, "");
  await expect(page.getByTestId("debug")).toContainText(/Qualité lâchée : [1-6] \/ 6/, { timeout: 30_000 });
  const demandes = await page.evaluate(() => [...new Set(window.echantillons)]);
  expect(demandes).toEqual([4, 2]);
});

test("l'étape atteinte survit au rechargement, et la netteté de l'URL l'ignore", async ({ page }) => {
  await jouerAuRalenti(page, "");
  await expect(page.getByTestId("debug")).toContainText(/Qualité lâchée : [1-6] \/ 6/, { timeout: 30_000 });
  const lireAuto = async (adresse: string) => {
    await page.goto(adresse);
    await page.getByRole("button", { name: "Réglages" }).click();
    await page.getByRole("button", { name: "Image", exact: true }).click();
    return page.getByTestId("nettete").locator("option").first().textContent();
  };
  expect(await lireAuto("/?test&debug")).toMatch(/^Auto \((Moyenne|Basse)\)$/);
  expect(await lireAuto("/?test&debug&nettete=haute")).toBe("Auto (Haute)");
});

test("une Partie finie sans baisse fait remonter d'une étape", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dj-rro.etapeQualite", "6"));
  await page.goto("/?test&debug");
  await importerDossier(page, MIX);
  await page.getByRole("button", { name: "Jouer" }).click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
  // Des frames de plus d'une seconde, que la mesure ignore : aucune baisse, quelle que soit la machine du test.
  await page.evaluate(() => {
    const suivante = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => window.setTimeout(() => suivante(f), 1_100);
  });
  await expect(page.getByTestId("fin")).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => localStorage.getItem("dj-rro.etapeQualite"))).toBe("5");
});

test("une netteté forcée ne baisse pas sur une machine lente, les effets si", async ({ page }) => {
  await jouerAuRalenti(page, "&nettete=haute");
  // La première baisse suffit : en Auto, c'est celle de la netteté.
  await expect(page.getByTestId("debug")).toContainText(/Qualité lâchée : [1-4] \/ 4/, { timeout: 30_000 });
  expect(await page.evaluate(() => [...new Set(window.echantillons)])).toEqual([4]);
});

test("la netteté choisie dans les Réglages survit au rechargement et vaut pour la Partie suivante", async ({ page }) => {
  await espionner(page);
  await page.goto("/?test&debug");
  await importerDossier(page, MIX);
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByRole("button", { name: "Image", exact: true }).click();
  const choix = page.getByTestId("nettete");
  await expect(choix).toHaveValue("auto");
  await expect(choix.locator("option")).toHaveText(["Auto (Haute)", "Haute", "Moyenne", "Basse"]);
  await choix.selectOption("moyenne");
  await attendreReglage(page, "nettete", "moyenne");

  await page.reload();
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByRole("button", { name: "Image", exact: true }).click();
  await expect(choix).toHaveValue("moyenne");
  await page.getByRole("button", { name: "Retour" }).click();
  // Après le rechargement, la Bibliothèque s'ouvre sur un Mix livré.
  await page.getByRole("button", { name: "Judge Taps" }).click();
  await jouer(page);
  await expect(page.getByTestId("debug")).toContainText(/Qualité lâchée : [1-4] \/ 4/, { timeout: 30_000 });
  expect(await page.evaluate(() => [...new Set(window.echantillons)])).toEqual([2]);
});
