// Les menus Signal dans Chrome (ADR 0021) : l'écran titre, l'Extrait du Mix choisi et les ondes qui
// suivent son son, la navigation au clavier et à la platine. L'oracle de la découpe : le passage
// décodé seul est, échantillon par échantillon, celui du Stem décodé en entier.

import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { type Brut, installerFausseManette } from "./fausse-manette";
import { importerDossier } from "./dossier";
import { ouvrirFiche } from "./commandes";

const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));

/** Le niveau de l'onde de chaque Lane, lu sur l'Extrait. */
const niveaux = (page: Page) =>
  page.evaluate(() => window.rroJeu!.extrait.lire().map((s) => Math.sqrt(s.reduce((n, x) => n + x * x, 0) / s.length)));
const joue = (page: Page) => page.evaluate(() => window.rroJeu!.extrait.joue !== null);
const regler = (page: Page, brut: Brut) =>
  page.evaluate((b) => (window as unknown as { reglerManette(b: Brut): void }).reglerManette(b), brut);
const geant = (page: Page) => page.getByRole("heading", { level: 1 });

async function importer(page: Page, ...mixes: string[]): Promise<void> {
  for (const mix of mixes) {
    const avant = await page.getByTestId("mix").count();
    await importerDossier(page, golden(`mixes/${mix}`));
    await expect(page.getByTestId("mix")).toHaveCount(avant + 1, { timeout: 30_000 });
  }
}

test("l'écran titre montre le logo, entier dans la fenêtre, en grand comme en étroit", async ({ page }) => {
  await page.goto("/?test&titre&contenu=/content-vide/");
  const logo = page.getByTestId("ecran-titre").getByRole("img", { name: "dj-rro" });
  await expect(logo).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  for (const taille of [{ width: 1280, height: 720 }, { width: 2560, height: 720 }, { width: 600, height: 900 }]) {
    await page.setViewportSize(taille);
    await expect(logo).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("ecran-titre").getByText("Appuie sur une touche ou clique")).toBeInViewport({ ratio: 1 });
  }
});

test("l'écran titre s'ouvre d'une touche ; l'Extrait du Mix choisi joue et anime l'onde de chaque Stem", async ({ page }) => {
  await page.goto("/?test&titre&contenu=/content-vide/");
  await expect(page.getByTestId("ecran-titre")).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Space");
  await expect(page.getByTestId("bibliotheque-vide")).toBeVisible();
  await importer(page, "sinus-3-lanes", "judge/taps");

  await expect.poll(() => joue(page), { timeout: 10_000 }).toBe(true);
  // Le Stem rouge de ce Mix est un métronome, muet entre deux clics : on lit les deux autres.
  await expect.poll(async () => Math.min(...(await niveaux(page)).slice(0, 2))).toBeGreaterThan(0.01);

  // Lancer une Partie coupe l'Extrait.
  await page.getByRole("button", { name: "Jouer" }).click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
  expect(await joue(page)).toBe(false);
});

test("au clavier : ↑ ↓ choisissent le Mix, ← → la Difficulté, D ouvre les actions, Échap les ferme", async ({ page }) => {
  await page.goto("/?test&contenu=/content-vide/");
  await importer(page, "judge/taps", "judge/tenue");
  await expect(geant(page)).toHaveText("Judge Tenue");
  await page.keyboard.press("ArrowUp");
  await expect(geant(page)).toHaveText("Judge Taps");
  const choisie = page.getByTestId("difficulte").getByRole("radio", { checked: true });
  await expect(choisie).toContainText("Easy");
  await page.keyboard.press("ArrowRight");
  await expect(choisie).toContainText("Expert");
  await page.keyboard.press("KeyD");
  await expect(page.getByTestId("actions")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("actions")).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
});

test("la pause se navigue au clavier, sans toucher à la Partie", async ({ page }) => {
  await page.goto("/?test&contenu=/content-vide/");
  await importer(page, "judge/taps");
  await page.getByRole("button", { name: "Jouer" }).click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Reprendre" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: "Quitter" })).toBeFocused();
  await page.keyboard.press("KeyA");
  await expect(page.getByRole("button", { name: "Jouer" })).toBeVisible();
});

test("à la platine : le plateau défile, le bouton vert valide", async ({ page }) => {
  await page.addInitScript(installerFausseManette);
  await page.goto("/?test&contenu=/content-vide/");
  await importer(page, "judge/taps", "judge/tenue");
  await page.getByRole("button", { name: "Réglages" }).click();
  await ouvrirFiche(page, "xbox");
  await page.getByTestId("manette-0").check();
  await page.getByRole("button", { name: "Retour" }).click();
  await page.getByRole("button", { name: "Retour" }).click();
  await expect(geant(page)).toHaveText("Judge Tenue");
  // Passé le délai où ce que la platine tient déjà ne compte pas.
  await page.waitForTimeout(300);
  await regler(page, { lx: -40 });
  await expect(geant(page)).toHaveText("Judge Taps");
  await regler(page, {});
  await regler(page, { boutons: [0] });
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
});

test("l'Extrait d'un Stem Opus est, à l'échantillon près, le passage du Stem entier", async ({ page }) => {
  await page.goto("/banc.html");
  const ecarts = await page.evaluate(async () => {
    const [{ encoderStem }, { decoderExtrait, departExtrait }] = await Promise.all([
      import("/src/import/encoder-stem.ts" as string),
      import("/src/signal/lecteur-extrait.ts" as string),
    ]);
    const FRAMES = 45 * 48_000 + 1_234;
    const contexte = new OfflineAudioContext({ numberOfChannels: 2, length: 1, sampleRate: 48_000 });
    // Un bruit filtré, sans période : un décalage d'une frame se verrait.
    let graine = 1;
    const stem = async () => {
      const s = new Float32Array(FRAMES);
      let a = 0;
      let b = 0;
      for (let i = 0; i < FRAMES; i++) {
        graine = (graine * 48_271) % 2_147_483_647;
        a += 0.08 * (graine / 1_073_741_823.5 - 1 - a);
        b += 0.08 * (a - b);
        s[i] = 2 * b;
      }
      return (await encoderStem(s, s)) as Blob;
    };
    const blobs = [await stem(), await stem(), await stem()];
    const extraits = (await decoderExtrait(contexte, new Map(["green", "blue", "red"].map((l, i) => [`${l}.opus`, blobs[i]])))) as AudioBuffer[];
    const debut = departExtrait(FRAMES) as number;
    return Promise.all(
      blobs.map(async (blob, i) => {
        const entier = (await contexte.decodeAudioData(await blob.arrayBuffer())).getChannelData(0);
        const extrait = extraits[i].getChannelData(0);
        let bruit = 0;
        let signal = 0;
        // Hors des fondus, qui changent le niveau.
        for (let f = 24_000; f < extrait.length - 24_000; f++) {
          signal += entier[debut + f] ** 2;
          bruit += (entier[debut + f] - extrait[f]) ** 2;
        }
        return { frames: entier.length, duree: extrait.length, snr: 10 * Math.log10(signal / bruit) };
      }),
    );
  });
  for (const e of ecarts) {
    expect(e.frames).toBe(45 * 48_000 + 1_234);
    expect(e.duree).toBe(20 * 48_000);
    expect(e.snr).toBeGreaterThan(40);
  }
});
