// Le HUD d'une Partie (ADR 0022), sur la démonstration figée : ses valeurs, sa couleur en Euphoria,
// et de 16:9 à 32:9, dans les deux langues, aucun texte qui en recouvre un autre ni le Highway.

import { expect, type Page, test } from "@playwright/test";
import { HighwayFraming } from "../src/highway/highway-framing";
import { DEFAULT_HIGHWAY_CONFIG as config } from "../src/highway/highway-layout";

const ECRANS = [
  { nom: "16:9", width: 1280, height: 720 },
  { nom: "21:9", width: 1680, height: 720 },
  { nom: "32:9", width: 2560, height: 720 },
];
/** Les textes les plus longs de chaque langue. */
const LANGUES = [
  { locale: "fr-FR", score: "99 999 999", serie: "9 999", jugement: "Tenue réussie" },
  { locale: "en-US", score: "99,999,999", serie: "9,999", jugement: "Hold complete" },
];

async function ouvrir(page: Page, reglage = ""): Promise<void> {
  await page.goto(`/?instant=8.25&test${reglage}`);
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
}

/** La demi-largeur du Highway à l'écran, en pixels, à la hauteur `y` (depuis le haut) : ses bords
 * sont des droites, données par deux de leurs points. */
function demiLargeur(width: number, height: number, y: number): number {
  const aspect = width / height;
  const pose = new HighwayFraming(config).for(aspect);
  const x = config.laneSpacing + config.crossfadeShift + 0.4 * config.laneSpacing;
  const [a, b] = [0, config.length].map((z) => {
    const p = HighwayFraming.project(pose, aspect, { x, y: 0, z });
    return { demi: (p.x - 0.5) * width, y: (1 - p.y) * height };
  });
  return y < b.y ? 0 : a.demi + ((y - a.y) / (b.y - a.y)) * (b.demi - a.demi);
}

/** Les rectangles de chaque texte, de la jauge et des charges. */
function rectangles(page: Page) {
  return page.evaluate(() => {
    const rects: { nom: string; left: number; right: number; top: number; bottom: number }[] = [];
    const ajouter = (nom: string, r: DOMRect) => rects.push({ nom, left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    for (const racine of document.querySelectorAll('[data-testid="hud"], [data-testid="jugement"]')) {
      const textes = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT);
      for (let n = textes.nextNode(); n; n = textes.nextNode()) {
        if (n.textContent?.trim() && !n.parentElement?.closest(".visuellement-cache")) {
          const plage = document.createRange();
          plage.selectNodeContents(n);
          // En hauteur, la boîte de l'élément : celle d'un texte descend sous la ligne de base,
          // où les chiffres n'ont rien.
          const t = plage.getBoundingClientRect();
          const e = n.parentElement!.getBoundingClientRect();
          ajouter(n.textContent.trim(), new DOMRect(t.x, Math.max(t.y, e.y), t.width, Math.min(t.bottom, e.bottom) - Math.max(t.y, e.y)));
        }
      }
    }
    document.querySelectorAll(".segment, .charge").forEach((e) => ajouter(e.className, e.getBoundingClientRect()));
    return rects;
  });
}

test("les valeurs du HUD, la jauge à trois segments et les charges de Rewind", async ({ page }) => {
  await ouvrir(page);
  await expect(page.getByTestId("score")).toHaveText(/^128\s450$/);
  await expect(page.getByTestId("serie")).toHaveText("23");
  await expect(page.getByTestId("multiplicateur")).toHaveText("x3");
  await expect(page.getByTestId("rewind")).toHaveText("1");
  await expect(page.getByTestId("jugement")).toHaveText("Perfect");
  const jauge = page.getByTestId("euphoria");
  await expect(jauge).toHaveAttribute("aria-valuenow", "2");
  await expect(jauge.locator(".segment")).toHaveCount(3);
  await expect(jauge.locator(".segment.plein")).toHaveCount(2);
  await expect(jauge.locator(".segment.gagne")).toHaveCount(0);
  await expect(page.locator(".charge.pleine")).toHaveCount(1);
  await expect(page.getByTestId("score")).toHaveCSS("font-family", /Big Shoulders Display/);
});

test("en Euphoria, la jauge et le multiplicateur prennent sa couleur", async ({ page }) => {
  const couleurs = () =>
    Promise.all([
      page.getByTestId("multiplicateur").evaluate((e) => getComputedStyle(e).color),
      page.locator(".segment.plein b").first().evaluate((e) => getComputedStyle(e).backgroundColor),
    ]);
  await ouvrir(page);
  expect(await couleurs()).toEqual(["rgb(255, 255, 255)", "rgb(255, 255, 255)"]);
  await ouvrir(page, "&euphorie");
  const [multiplicateur, segment] = await couleurs();
  expect(multiplicateur).toBe(segment);
  expect(multiplicateur).not.toBe("rgb(255, 255, 255)");
});

test("pendant l'Euphoria, la jauge montre les temps restants, et à part le segment gagné entre-temps", async ({ page }) => {
  await ouvrir(page, "&euphorie");
  const jauge = page.getByTestId("euphoria");
  // 24 temps restants, à 16 par segment.
  await expect(jauge).toHaveAttribute("aria-valuenow", "1.5");
  await expect(jauge.locator(".segment.gagne")).toHaveCount(1);
  const pleins = () => jauge.locator(".segment").evaluateAll((l) => l.map((s) => s.querySelector("b")!.getBoundingClientRect().width / s.getBoundingClientRect().width));
  await expect.poll(async () => (await pleins()).map((p) => Math.round(p * 100))).toEqual([100, 50, 0]);
});

for (const { locale, score, serie, jugement } of LANGUES) {
  test.describe(locale, () => {
    test.use({ locale });
    for (const { nom, width, height } of ECRANS) {
      test(`en ${nom}, aucun texte du HUD n'en recouvre un autre ni le Highway`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await ouvrir(page);
        for (const [id, texte] of [["score", score], ["serie", serie], ["multiplicateur", "x8"], ["jugement", jugement]]) {
          await page.getByTestId(id).evaluate((e, t) => (e.textContent = t), texte);
        }
        const rects = await rectangles(page);
        expect(rects.length).toBeGreaterThan(8);
        const fautes: string[] = [];
        rects.forEach((a, i) => {
          if (a.left < 0 || a.right > width || a.top < 0 || a.bottom > height) {
            fautes.push(`${a.nom} sort de l'écran`);
          }
          const demi = demiLargeur(width, height, a.bottom);
          if (a.right > width / 2 - demi && a.left < width / 2 + demi) {
            fautes.push(`${a.nom} recouvre le Highway`);
          }
          for (const b of rects.slice(i + 1)) {
            if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) {
              fautes.push(`${a.nom} recouvre ${b.nom}`);
            }
          }
        });
        expect(fautes).toEqual([]);
      });
    }
  });
}
