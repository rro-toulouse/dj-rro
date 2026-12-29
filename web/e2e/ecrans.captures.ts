// Captures de chaque écran que voit le joueur, en anglais et en français, en 16:9 et en 32:9 (PRD
// M18, CA-4, `manuel`). Pas un test : un script lancé à la demande, hors CI, pour relire la mise en
// page à l'œil. `npm run captures` (dans `web/`) écrit les PNG dans `web/captures/<série>/` (ignoré
// par git), une série par appel : `RRO_CAPTURES=avant npm run captures`, `courantes` par défaut.
//
// Les écrans : la Bibliothèque vide puis avec des Mix (livrés, de /content-test/, et un Mix importé), une
// erreur affichée (un Mix invalide importé), les Playlists, les Réglages section par section, la
// calibration d'une platine (fausse API Gamepad et faux WebHID), la Partie avec le HUD, la pause, l'écran
// de fin et `calibration.html`.

import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { installerFauxHid } from "./faux-hid";
import { installerFausseManette } from "./fausse-manette";
import { entreesDuScript } from "./script";
import { importerDossier } from "./dossier";
import { ligneAppareil } from "./commandes";

const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));
const module = new WebAssembly.Module(
  readFileSync(new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url)),
);
const TAPS = entreesDuScript(module, readFileSync(golden("judge/taps/script.json"), "utf8"));

const SERIE = process.env.RRO_CAPTURES ?? "courantes";
const DOSSIER = fileURLToPath(new URL(`../captures/${SERIE}/`, import.meta.url));

const LANGUES = [
  { langue: "en", locale: "en-US", playlist: "Friday night" },
  { langue: "fr", locale: "fr-FR", playlist: "Soirée du vendredi" },
] as const;
const FORMATS = [
  { nom: "16x9", width: 1920, height: 1080 },
  { nom: "32x9", width: 3840, height: 1080 },
] as const;

/** Un bouton dont le nom est l'un de `noms` (anglais ou français). */
const bouton = (page: Page, ...noms: string[]) =>
  page.getByRole("button", { name: new RegExp(`^(${noms.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`) });

/** Le nombre affiché par `id`, quelle que soit la langue. */
const nombre = async (page: Page, id: string) => Number((await page.getByTestId(id).textContent())?.replace(/[\s,.]/g, ""));

for (const { langue, locale, playlist } of LANGUES) {
  for (const format of FORMATS) {
    test(`${langue} ${format.nom}`, async ({ browser }) => {
      test.setTimeout(240_000);
      const dossier = `${DOSSIER}${langue}-${format.nom}/`;
      mkdirSync(dossier, { recursive: true });
      let rang = 0;
      const capturer = async (page: Page, nom: string) => {
        rang += 1;
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${dossier}${String(rang).padStart(2, "0")}-${nom}.png` });
      };
      await capturerLeJeu(browser, locale, format, playlist, capturer);
      await capturerLaCalibration(browser, locale, format, capturer);
    });
  }
}

async function nouvellePage(
  browser: Browser,
  locale: string,
  format: { width: number; height: number },
): Promise<Page> {
  const contexte = await browser.newContext({ locale, viewport: { width: format.width, height: format.height } });
  const page = await contexte.newPage();
  await page.addInitScript(installerFausseManette);
  await page.addInitScript(installerFauxHid, { autorisee: true, installer: true });
  return page;
}

async function capturerLeJeu(
  browser: Browser,
  locale: string,
  format: { width: number; height: number },
  playlist: string,
  capturer: (page: Page, nom: string) => Promise<void>,
): Promise<void> {
  // Bibliothèque vide, puis une erreur : un Mix sans Stem rouge.
  const vide = await nouvellePage(browser, locale, format);
  await vide.goto("/?test&contenu=/content-vide/");
  await expect(vide.getByTestId("bibliotheque-vide")).toBeVisible({ timeout: 30_000 });
  await capturer(vide, "bibliotheque-vide");
  await vide.getByTestId("dossier-mix").setInputFiles(golden("mixes/invalides/stem-manquant"));
  await expect(vide.locator("#app").getByRole("alert")).not.toBeEmpty({ timeout: 30_000 });
  await capturer(vide, "erreur");
  await vide.context().close();

  // Bibliothèque avec les Mix livrés de la fixture et un Mix importé.
  const page = await nouvellePage(browser, locale, format);
  // Sans carte graphique, une Partie en netteté haute est trop lente pour ce script en 32:9.
  await page.goto("/?test&contenu=/content-test/&nettete=basse");
  await page.waitForFunction(() => window.rroJeu !== undefined, undefined, { timeout: 60_000 });
  await expect(page.getByTestId("mix")).toHaveCount(2, { timeout: 30_000 });
  await importerDossier(page, golden("mixes/judge/euphoria"));
  await expect(page.getByTestId("mix")).toHaveCount(3, { timeout: 30_000 });
  await expect(page.getByTestId("fiche").getByTestId("duree")).toBeVisible();
  await capturer(page, "bibliotheque");

  // Playlists : une Playlist de deux Mix.
  await bouton(page, "Playlists").click();
  await capturer(page, "playlists-vide");
  await bouton(page, "New Playlist", "Nouvelle Playlist").click();
  await page.getByTestId("nom-playlist").fill(playlist);
  await page.getByTestId("nom-playlist").press("Enter");
  for (const titre of ["Judge Taps", "Effets"]) {
    await page.getByTestId("mix-a-ajouter").selectOption({ label: titre });
    await bouton(page, "Add", "Ajouter").click();
  }
  await expect(page.getByTestId("mix-playlist")).toHaveCount(2);
  await capturer(page, "playlists");
  await bouton(page, "Delete Playlist", "Supprimer la Playlist").click();
  await expect(page.getByTestId("confirmation-playlist")).toBeVisible();
  await capturer(page, "playlists-suppression");
  await bouton(page, "Cancel", "Annuler").click();
  await bouton(page, "Back", "Retour").click();

  // Réglages, section par section : la manette n°1 est une platine.
  await bouton(page, "Settings", "Réglages").click();
  await expect(page.getByTestId("reglages")).toBeVisible();
  await capturer(page, "reglages-son");
  await bouton(page, "Image", "Image").click();
  await capturer(page, "reglages-image");
  await bouton(page, "Language", "Langue").click();
  await capturer(page, "reglages-langue");
  await bouton(page, "Save", "Sauvegarde").click();
  await capturer(page, "reglages-sauvegarde");
  await bouton(page, "Controls", "Commandes").click();
  await expect(ligneAppareil(page, "wii")).toHaveText(/Active$/, { timeout: 30_000 });
  await capturer(page, "reglages-commandes");
  for (const cle of ["ps3", "xbox", "clavier", "wii"] as const) {
    await ligneAppareil(page, cle).click();
    if (cle === "xbox") await page.getByTestId("manette-0").check();
    await capturer(page, `reglages-fiche-${cle}`);
    // La fiche Wii reste ouverte : sa calibration suit.
    if (cle !== "wii") await bouton(page, "Back", "Retour").click();
  }

  // Calibration de la platine active (la Wii, prise d'abord en automatique) : la première étape,
  // puis son aperçu.
  await page.getByTestId("reglages").getByRole("button", { name: /^(Calibrate|Calibrer)$/ }).click();
  await expect(page.getByTestId("calibration-etape")).toBeVisible();
  await capturer(page, "calibration-platine");
  await bouton(page, "Start", "Commencer").click();
  await expect(page.getByTestId("calibration-apercu")).not.toBeEmpty();
  await capturer(page, "calibration-platine-apercu");
  await bouton(page, "Cancel", "Annuler").click();
  await bouton(page, "Back", "Retour").click();
  await bouton(page, "Back", "Retour").click();

  // Partie, sur le Mix livré Judge Taps (téléchargé au lancement) : le HUD, la pause, puis la fin.
  await page.getByTestId("mix").filter({ hasText: "Judge Taps" }).locator("button.choix").click();
  // Le script est celui d'Expert.
  await page.getByTestId("difficulte").getByRole("radio", { name: /^Expert/ }).click();
  await bouton(page, "Play", "Jouer").click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate((mots) => window.rroJeu!.scripter(mots), TAPS)).toBe(0);
  await expect.poll(() => nombre(page, "score"), { timeout: 30_000 }).toBeGreaterThan(0);
  await capturer(page, "partie");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pause")).toBeVisible();
  await capturer(page, "pause");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("fin")).toBeVisible({ timeout: 60_000 });
  await capturer(page, "fin");
  await bouton(page, "Menu", "Menu").click();

  // La Playlist : le décompte, le Mix suivant et le total dans le HUD, puis le récapitulatif.
  await bouton(page, "Playlists").click();
  await bouton(page, "Start", "Lancer").click();
  await expect(page.getByTestId("decompte")).toBeVisible({ timeout: 30_000 });
  await capturer(page, "playlist-decompte");
  expect(await page.evaluate((mots) => window.rroJeu!.scripter(mots), TAPS)).toBe(0);
  // Le décompte du premier Mix passé, celui du suivant.
  await expect(page.getByTestId("decompte")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId("decompte")).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(4_000);
  await capturer(page, "playlist-partie");
  await expect(page.getByTestId("recapitulatif")).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1_500);
  await capturer(page, "playlist-recapitulatif");
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(1_500);
  await capturer(page, "playlist-recapitulatif-mix");
  await page.context().close();
}

async function capturerLaCalibration(
  browser: Browser,
  locale: string,
  format: { width: number; height: number },
  capturer: (page: Page, nom: string) => Promise<void>,
): Promise<void> {
  const page = await nouvellePage(browser, locale, format);
  await page.goto("/calibration.html");
  await expect(page.getByTestId("consigne")).not.toBeEmpty({ timeout: 30_000 });
  await capturer(page, "calibration");
  await page.keyboard.press("Enter");
  await capturer(page, "calibration-etape");
  await page.context().close();
}
