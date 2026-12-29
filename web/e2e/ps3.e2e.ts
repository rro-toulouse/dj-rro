// Platine PS3 par WebHID dans la page du jeu (ADR 0018). Un faux dongle (faux-hid-ps3.ts), installé
// avant le jeu, rejoue les captures de la vraie platine (engine/tests/hardware/ps3/).
// - Le choix dans la section « Commandes » des Réglages, puis « Reconnecter la platine PS3 » une fois
//   le dongle débranché, même après un rechargement.
// - Pendant une Partie : la platine joue, le clavier prend le relais quand elle s'éteint, et elle
//   revient seule.
// - La calibration par l'écran guidé, relue après un rechargement.

import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { capturePs3 } from "../tests/jeu/ps3-aide";
import { importerDossier } from "./dossier";
import { installerFauxHidPs3 } from "./faux-hid-ps3";
import { ouvrirFiche } from "./commandes";

const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));

function erreursDe(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(m.text());
  });
  return erreurs;
}

async function ouvrir(page: Page, autorise: boolean): Promise<void> {
  await page.addInitScript(installerFauxHidPs3, { autorise, installer: true });
  await page.goto("/?test&debug&nettete=basse");
}

async function ouvrirCommandes(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Réglages" }).click();
  await ouvrirFiche(page, "ps3");
}

const rejouer = (page: Page, nom: string) =>
  page.evaluate((lignes) => window.fauxHidPs3!.rejouer(lignes, "immediat"), capturePs3(nom));

const actif = (page: Page) => page.evaluate(() => window.rroJeu?.appareils.actif.type);

test("la platine PS3 se choisit dans les Réglages, puis se reconnecte après un débranchement", async ({ page }) => {
  const erreurs = erreursDe(page);
  await ouvrir(page, false);
  await ouvrirCommandes(page);
  const etat = page.getByTestId("etat-appareil");
  const conseil = page.getByTestId("conseil-appareil");
  await expect(etat).toHaveText("À connecter");

  await page.getByRole("button", { name: "Choisir la platine PS3…" }).click();
  await expect(etat).toHaveText("Éteinte");
  await expect(conseil).toContainText("éteinte");
  await rejouer(page, "repos");
  await expect(etat).toHaveText("Active");

  await rejouer(page, "eteinte");
  await expect(etat).toHaveText("Éteinte");
  await expect(conseil).toContainText("éteinte");
  await expect.poll(() => actif(page)).toBe("clavier");

  await page.evaluate(() => window.fauxHidPs3!.debrancher());
  await expect(etat).toHaveText("Éteinte");
  await expect(conseil).toContainText("déconnectée");
  await expect(page.getByRole("button", { name: "Reconnecter la platine PS3" })).toBeVisible();

  // Une page neuve, sans autorisation : le réglage gardé suffit à proposer la reconnexion.
  await page.reload();
  await ouvrirCommandes(page);
  await expect(etat).toHaveText("Éteinte");
  await expect(conseil).toContainText("déconnectée");
  await page.getByRole("button", { name: "Reconnecter la platine PS3" }).click();
  await rejouer(page, "repos");
  await expect(etat).toHaveText("Active");
  expect(erreurs).toEqual([]);
});

test("pendant une Partie, le clavier prend le relais de la platine éteinte, puis elle revient seule", async ({ page }) => {
  const erreurs = erreursDe(page);
  await ouvrir(page, true);
  await expect.poll(() => page.evaluate(() => window.rroJeu?.appareils.appareils.length), { timeout: 30_000 }).toBe(2);
  await rejouer(page, "repos");
  expect(await actif(page)).toBe("ps3");
  await importerDossier(page, golden("mixes/judge/taps"));
  await expect(page.getByRole("button", { pressed: true }).getByTestId("titre")).toHaveText("Judge Taps");
  await page.getByRole("button", { name: "Jouer" }).click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });

  /** Les Turntable States du Journal : boutons et Platter Speed. */
  const etats = () =>
    page.evaluate(async () => {
      const charger = (chemin: string) => import(/* @vite-ignore */ chemin);
      const { decoderEnregistrement } = (await charger("/src/partie/enregistrement.ts")) as typeof import("../src/partie/enregistrement");
      const F = (await charger("/src/moteur/format.ts")) as typeof import("../src/moteur/format");
      const mots = Int32Array.from(decoderEnregistrement(window.rroJeu!.enregistrementEnCours()!).commandes);
      const vue = new DataView(mots.buffer);
      const lus: { boutons: number; vitesse: number }[] = [];
      for (let debut = 0; debut < mots.length; debut += F.MOTS_COMMANDE) {
        if (mots[debut] === F.CMD_INPUT) {
          lus.push({ boutons: mots[debut + 1], vitesse: vue.getFloat64(debut * 4 + 16, true) });
        }
      }
      return lus;
    });

  // Toute la séquence dans la page, en moins d'une seconde : le Mix ne dure que 15 s, et sur la CI, sans
  // carte graphique, une image prend 0,5 s et chaque aller-retour avec la page plusieurs images.
  const horaire = capturePs3("platine-horaire");
  const pic = horaire.findIndex((l) => l.data[6] > 134);
  const captures = {
    tour: horaire.slice(pic, pic + 40).map((l) => ({ ...l, tUs: l.tUs - horaire[pic].tUs })),
    eteinte: capturePs3("eteinte"),
    repos: capturePs3("repos").slice(0, 20),
  };
  const actifs = await page.evaluate(async ({ tour, eteinte, repos }) => {
    const { appareils } = window.rroJeu!;
    const vus: string[] = [];
    await window.fauxHidPs3!.rejouer(tour, "reel");
    vus.push(appareils.actif.type);
    await window.fauxHidPs3!.rejouer(eteinte, "immediat");
    vus.push(appareils.actif.type);
    for (const type of ["keydown", "keyup"]) {
      window.dispatchEvent(new KeyboardEvent(type, { code: "KeyA", key: "a", cancelable: true }));
    }
    await window.fauxHidPs3!.rejouer(repos, "immediat");
    vus.push(appareils.actif.type);
    return vus;
  }, captures);
  expect(actifs).toEqual(["ps3", "clavier", "ps3"]);

  // Le moteur a reçu le plateau, puis le bouton Green du clavier.
  let lus: Awaited<ReturnType<typeof etats>> = [];
  await expect
    .poll(async () => (lus = await etats()).some((e) => e.boutons === 1), { timeout: 30_000 })
    .toBe(true);
  expect(Math.max(...lus.slice(0, lus.findIndex((e) => e.boutons === 1)).map((e) => e.vitesse))).toBeGreaterThan(0.5);
  expect(erreurs).toEqual([]);
});

test("la platine PS3 se calibre par l'écran guidé, et sa calibration est relue après un rechargement", async ({ page }) => {
  const erreurs = erreursDe(page);
  await ouvrir(page, true);
  await ouvrirCommandes(page);
  await expect(page.getByTestId("conseil-appareil")).toContainText("éteinte");
  await rejouer(page, "repos");
  await expect(page.getByTestId("calibration-gardee")).toHaveText("réglages par défaut (pas encore calibrée)");

  await page.getByRole("button", { name: "Calibrer", exact: true }).click();
  for (const [titre, nom] of [
    ["Étape 1 sur 4 : Repos", "repos"],
    ["Étape 2 sur 4 : Crossfader", "crossfader"],
    ["Étape 3 sur 4 : 5 tours, sens horaire", "platine-horaire"],
    ["Étape 4 sur 4 : 5 tours, sens antihoraire", "platine-antihoraire"],
  ]) {
    await expect(page.getByTestId("calibration-etape")).toContainText(titre);
    await page.getByRole("button", { name: "Commencer" }).click();
    await rejouer(page, nom);
    await page.getByRole("button", { name: "Valider" }).click();
    await expect(page.getByTestId("calibration-erreur")).toHaveCount(0);
  }
  const calibration =
    "1 unité = 0,0898 tour/s (horaire), 0,1079 tour/s (antihoraire) · Crossfader de 12 à 1010 · zone morte ±0";
  await expect(page.getByTestId("calibration-resultat")).toHaveText(`Calibration gardée : ${calibration}`);
  await page.getByRole("button", { name: "Terminer" }).click();

  await page.reload();
  await ouvrirCommandes(page);
  await expect(page.getByTestId("conseil-appareil")).toContainText("éteinte");
  await rejouer(page, "repos");
  await expect(page.getByTestId("calibration-gardee")).toHaveText(calibration);
  expect(erreurs).toEqual([]);
});

declare global {
  interface Window {
    fauxHidPs3?: import("./faux-hid-ps3").FauxHidPs3;
  }
}
