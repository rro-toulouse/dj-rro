// Le HUD d'une Partie (ADR 0022), sur la démonstration figée : ses valeurs, sa couleur en Euphoria,
// et de 16:9 à 32:9, dans les deux langues, aucun texte qui en recouvre un autre ni le Highway.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { HighwayFraming } from "../src/highway/highway-framing";
import { DEFAULT_HIGHWAY_CONFIG as config } from "../src/highway/highway-layout";
import { importerDossier } from "./dossier";
import { entreesDuScript } from "./script";

const ECRANS = [
  { nom: "16:9", width: 1280, height: 720 },
  { nom: "21:9", width: 1680, height: 720 },
  { nom: "32:9", width: 2560, height: 720 },
];
/** Les textes les plus longs de chaque langue. */
const LANGUES = [
  { locale: "fr-FR", jouer: "Jouer", score: "99 999 999", serie: "9 999", jugement: "Tenue réussie" },
  { locale: "en-US", jouer: "Play", score: "99,999,999", serie: "9,999", jugement: "Hold complete" },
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

/** Les rectangles de chaque texte, de la jauge, des charges et du rappel, même éteint. */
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
    document.querySelectorAll(".segment, .charge, .rappel svg, .barreau").forEach((e) => ajouter(e.getAttribute("class") ?? e.tagName, e.getBoundingClientRect()));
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

test("à droite du multiplicateur en cours, une jauge se remplit, un barreau par Note", async ({ page }) => {
  await ouvrir(page);
  const jauge = page.getByTestId("jauge-multiplicateur");
  await expect(jauge).toHaveAccessibleName("Progression du multiplicateur");
  await expect(jauge).toHaveAttribute("aria-valuenow", "7");
  await expect(jauge).toHaveText("");
  await expect(jauge.locator(".barreau")).toHaveCount(8);
  await expect(jauge.locator(".barreau.plein")).toHaveCount(7);
  // Les barreaux sont à droite du chiffre, et dans sa hauteur.
  const chiffre = (await page.getByTestId("multiplicateur").boundingBox())!;
  for (const barreau of await jauge.locator(".barreau").all()) {
    const b = (await barreau.boundingBox())!;
    expect(b.x).toBeGreaterThan(chiffre.x + chiffre.width);
    expect(b.y).toBeGreaterThanOrEqual(chiffre.y);
    expect(b.y + b.height).toBeLessThanOrEqual(chiffre.y + chiffre.height);
  }
  const plein = () => jauge.locator(".barreau.plein").first().evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await plein()).toBe("rgb(255, 255, 255)");
  await ouvrir(page, "&euphorie");
  await expect(page.getByTestId("multiplicateur")).toHaveText("x6");
  expect(await plein()).toBe(await page.getByTestId("multiplicateur").evaluate((e) => getComputedStyle(e).color));
});

test("en mouvement réduit, ni le multiplicateur ni les barreaux ne bougent", async ({ page }) => {
  await ouvrir(page);
  // Les classes d'une série qui vient de monter.
  await page.locator(".multiplicateur, .progression").evaluateAll((l) => l.forEach((e) => e.classList.add("monte")));
  const animations = () =>
    page.locator(".multiplicateur, .barreau").evaluateAll((l) => [...new Set(l.map((e) => getComputedStyle(e).animationName !== "none"))]);
  expect(await animations()).toEqual([true]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await animations()).toEqual([false]);
  await expect(page.locator(".barreau.plein")).toHaveCount(7);
});

test("une série cassée montre le multiplicateur perdu en rouge, puis x1 et une jauge vide", async ({ page }) => {
  const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));
  const module = new WebAssembly.Module(readFileSync(new URL("../public/rro_web.wasm", import.meta.url)));
  // 40 Notes réussies, puis des Strays.
  const script = entreesDuScript(module, readFileSync(golden("judge/rewind/script.json"), "utf8"));
  await page.setViewportSize({ width: 480, height: 270 });
  await page.goto("/?test&nettete=basse");
  await importerDossier(page, golden("mixes/judge/rewind"));
  await expect(page.getByTestId("difficulte").getByRole("radio", { checked: true })).toContainText("Easy");
  await page.getByRole("button", { name: "Jouer", exact: true }).click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
  // Relevés dans la page : la perte dure moins d'une demi-seconde.
  const etats = await page.evaluateHandle(() => {
    const hud = document.querySelector('[data-testid="hud"]')!;
    const vus: string[] = [];
    const relever = (): void => {
      const actuel = hud.querySelector(".multiplicateur")!;
      const etat = [
        hud.querySelector('[data-testid="multiplicateur"]')!.textContent,
        actuel.classList.contains("perdu") ? "perdu" : "",
        hud.querySelectorAll(".barreau.plein").length === 8 ? "pleine" : "",
      ].filter(Boolean).join(" ");
      if (vus.at(-1) !== etat) vus.push(etat);
    };
    relever();
    new MutationObserver(relever).observe(hud, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"] });
    return vus;
  });
  expect(await page.evaluate((mots) => window.rroJeu!.scripter(mots), script)).toBe(0);
  await expect
    .poll(async () => (await etats.jsonValue()).slice(0, 7), { timeout: 40_000 })
    .toEqual(["x1", "x2", "x3", "x4 pleine", "x4 perdu pleine", "x4 perdu", "x1"]);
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

test("une Rewind Charge gagnée allume le disque, une série cassée la rappelle 3 s, le Rewind éteint tout", async ({ page }) => {
  const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));
  const module = new WebAssembly.Module(readFileSync(new URL("../public/rro_web.wasm", import.meta.url)));
  // 40 Notes réussies, des Strays, neuf Notes réussies, puis le geste de Rewind.
  const script = entreesDuScript(module, readFileSync(golden("judge/rewind/script.json"), "utf8"));
  // La première Note tombe 2,5 s après le départ : une scène légère, pour que le script parte à temps sur un runner lent.
  await page.setViewportSize({ width: 480, height: 270 });
  await page.goto("/?test&nettete=basse");
  await importerDossier(page, golden("mixes/judge/rewind"));
  await expect(page.getByTestId("difficulte").getByRole("radio", { checked: true })).toContainText("Easy");
  await page.getByRole("button", { name: "Jouer", exact: true }).click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
  // Relevés dans la page : sur un runner lent, un état d'une seconde passe entre deux lectures.
  const etats = await page.evaluateHandle(() => {
    const hud = document.querySelector('[data-testid="hud"]')!;
    const vus: string[] = [];
    const relever = (): void => {
      const charge = hud.querySelector(".charge.pleine") ? "prête" : "éteint";
      const etat = hud.querySelector(".rappel.visible") ? `${charge}, rappel` : charge;
      if (vus.at(-1) !== etat) vus.push(etat);
    };
    relever();
    new MutationObserver(relever).observe(hud, { subtree: true, attributes: true, attributeFilter: ["class"] });
    return vus;
  });
  expect(await page.evaluate((mots) => window.rroJeu!.scripter(mots), script)).toBe(0);
  await expect
    .poll(() => etats.jsonValue(), { timeout: 40_000 })
    .toEqual(["éteint", "prête", "prête, rappel", "prête", "éteint"]);
});

test("le disque recule avec les temps, et reste immobile en mouvement réduit", async ({ page }) => {
  await ouvrir(page);
  const sillon = page.locator(".charge .sillon");
  const tourne = () => sillon.evaluate((e) => {
    e.style.setProperty("--angle", "-90deg");
    e.getAnimations().forEach((a) => a.finish());
    return getComputedStyle(e).transform;
  });
  expect(await tourne()).toMatch(/^matrix\(0, -1, 1, 0,/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await tourne()).toBe("none");
  await expect(page.locator(".charge .gain")).toHaveCSS("animation-name", "none");
});

for (const { locale, jouer, score, serie, jugement } of LANGUES) {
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

    test("en pause, le menu passe devant le HUD et aucun texte ne se mêle à ses mots", async ({ page }) => {
      await page.goto("/?test");
      await importerDossier(page, fileURLToPath(new URL("../../engine/tests/golden/mixes/judge/taps", import.meta.url)));
      await page.getByRole("button", { name: jouer, exact: true }).click();
      await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("pause")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      for (const id of ["euphoria", "jauge-multiplicateur", "jugement", "rappel-rewind"]) {
        await expect(page.getByTestId(id)).toBeHidden();
      }
      await expect(page.locator(".charge")).toBeHidden();
      for (const id of ["score", "serie", "multiplicateur"]) {
        await expect(page.getByTestId(id)).toBeVisible();
      }
      for (const { nom, width, height } of ECRANS) {
        await page.setViewportSize({ width, height });
        for (const [id, texte] of [["score", score], ["serie", serie], ["multiplicateur", "x8"]]) {
          await page.getByTestId(id).evaluate((e, t) => (e.textContent = t), texte);
        }
        const { fautes, devant } = await page.evaluate(() => {
          const pause = document.querySelector('[data-testid="pause"]')!;
          const hud = document.querySelector('[data-testid="hud"]')!;
          const boite = (e: Element) => {
            const plage = document.createRange();
            plage.selectNodeContents(e);
            return { nom: e.textContent!.trim(), r: plage.getBoundingClientRect() };
          };
          const mots = [...pause.querySelectorAll("h2, button")].map(boite);
          const textes = [...hud.querySelectorAll(".score > *, .serie > *, .multiplicateur > strong")].map(boite);
          const fautes = mots.flatMap((m) =>
            textes
              .filter((t) => m.r.left < t.r.right && t.r.left < m.r.right && m.r.top < t.r.bottom && t.r.top < m.r.bottom)
              .map((t) => `${m.nom} et ${t.nom}`),
          );
          // Aucun des deux n'a de z-index : le dernier du document est peint par-dessus.
          return { fautes, devant: (hud.compareDocumentPosition(pause) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 };
        });
        expect(fautes, nom).toEqual([]);
        expect(devant, "le voile est peint sur le HUD").toBe(true);
      }
    });
  });
}
