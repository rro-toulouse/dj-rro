// Calibration des platines dans la page du jeu (PRD M15, ticket 4, CA-8) : l'écran guidé, ouvert
// par « Calibrer » dans la section « Commandes » des Réglages, produit une calibration qui est relue
// après un rechargement.
// - Platine Xbox 360 : une fausse API Gamepad, installée avant le jeu, dont le test règle les axes ;
// - Platine Wii : le faux `navigator.hid` (faux-hid.ts), qui rejoue les captures WebHID.
// Les valeurs exactes sur des étapes scriptées sont vérifiées par Vitest (xbox.test.ts,
// wii-calibration.test.ts).

import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { installerFauxHid, type LigneFauxHid } from "./faux-hid";
import { type Brut, installerFausseManette } from "./fausse-manette";

function erreursDe(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(m.text());
  });
  return erreurs;
}

const regler = (page: Page, brut: Brut) =>
  page.evaluate((b) => (window as unknown as { reglerManette(b: Brut): void }).reglerManette(b), brut);

/** Ouvre les Réglages une fois les Mix affichés : leur arrivée déplace le bouton, et un clic en cours
 * se perdrait. */
async function ouvrirReglages(page: Page): Promise<void> {
  await expect(page.getByTestId("mix").first()).toBeVisible();
  await page.getByRole("button", { name: "Réglages" }).click();
}

async function etape(page: Page, titre: string, mesurer: () => Promise<void>): Promise<void> {
  await expect(page.getByTestId("calibration-etape")).toContainText(titre);
  await page.getByRole("button", { name: "Commencer" }).click();
  await mesurer();
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page.getByTestId("calibration-erreur")).toHaveCount(0);
}

test("CA-8 : la platine Xbox 360 se calibre par l'écran guidé, et sa calibration est relue après un rechargement", async ({
  page,
}) => {
  const erreurs = erreursDe(page);
  await page.addInitScript(installerFausseManette);
  await page.goto("/?test");
  await ouvrirReglages(page);
  await page.getByRole("button", { name: "Commandes", exact: true }).click();
  await expect(page.getByTestId("calibration-gardee")).toHaveCount(0);
  await page.getByTestId("manette-0").check();
  await expect(page.getByTestId("calibration-gardee")).toHaveText(
    "Platine Xbox 360 : réglages par défaut (pas encore calibrée)",
  );
  await expect(page.getByTestId("input-device-actif")).toContainText("Actif : Platine Xbox 360 (manette n°1)");

  await page.getByRole("button", { name: "Calibrer : Platine Xbox 360 (manette n°1)" }).click();
  await etape(page, "Étape 1 sur 3 : Repos", async () => {
    await regler(page, { lx: 1 });
    await expect(page.getByTestId("calibration-apercu")).toHaveText("Plateau au repos : ±1");
  });
  await etape(page, "Étape 2 sur 3 : Crossfader", async () => {
    await regler(page, { ry: -30_000 });
    await expect(page.getByTestId("calibration-apercu")).toContainText("30000");
    await regler(page, { ry: 30_000 });
    await expect(page.getByTestId("calibration-apercu")).toHaveText("Crossfader : de −30000 à 30000");
  });
  await etape(page, "Étape 3 sur 3 : 5 tours", async () => {
    await regler(page, { lx: 50 });
    await expect(page.getByTestId("calibration-apercu")).toHaveText(/Plateau : ([2-9]\d|\d{3,}) unités cumulées/);
    await regler(page, {});
  });

  const resultat = page.getByTestId("calibration-resultat");
  await expect(resultat).toHaveText(/^Calibration gardée : 1 unité = \d,\d{4} tour\/s · Crossfader de −30000 à 30000 · zone morte ±1$/);
  const garde = (await resultat.textContent())!.replace("Calibration gardée : ", "");
  await page.getByRole("button", { name: "Terminer" }).click();
  await expect(page.getByTestId("calibration-gardee")).toHaveText(`Platine Xbox 360 : ${garde}`);
  await expect(page.getByRole("button", { name: "Calibrer : Platine Xbox 360 (manette n°1)" })).toBeFocused();

  await page.reload();
  await ouvrirReglages(page);
  await page.getByRole("button", { name: "Commandes", exact: true }).click();
  await expect(page.getByTestId("calibration-gardee")).toHaveText(`Platine Xbox 360 : ${garde}`);
  // La platine relit cette calibration : le Crossfader à sa borne mesurée donne −1.
  await expect(page.getByTestId("input-device-actif")).toContainText("Platine Xbox 360");
  const crossfader = await page.evaluate(async () => {
    const recus: number[] = [];
    const debrancher = window.rroJeu!.appareils.brancher({ input: (e) => void recus.push(e.crossfader) });
    (window as unknown as { reglerManette(b: { ry: number }): void }).reglerManette({ ry: 30_000 });
    await new Promise((r) => setTimeout(r, 200));
    debrancher();
    return recus.at(-1);
  });
  expect(crossfader).toBe(-1);
  expect(erreurs).toEqual([]);
});

function capture(nom: string): LigneFauxHid[] {
  const texte = readFileSync(new URL(`../../engine/tests/hardware/wii/webhid/${nom}.jsonl`, import.meta.url), "utf8");
  return texte
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => {
      const { t_us, ext } = JSON.parse(l) as { t_us: number; ext: string };
      return { tUs: t_us, ext: ext.split(" ").map((o) => parseInt(o, 16)) };
    });
}

test("CA-8 : la platine Wii se calibre sur les captures rejouées, et sa calibration est relue après un rechargement", async ({
  page,
}) => {
  const erreurs = erreursDe(page);
  await page.addInitScript(installerFauxHid, { autorisee: true, installer: true });
  await page.goto("/?test");
  await ouvrirReglages(page);
  await page.getByRole("button", { name: "Commandes", exact: true }).click();
  await expect(page.getByTestId("platine-wii")).toHaveText("Platine Wii connectée.", { timeout: 30_000 });

  await page.getByRole("button", { name: "Calibrer : Platine Wii" }).click();
  const rejouer = async (nom: string) => {
    await page.evaluate((l) => window.fauxHid!.rejouer(l, "immediat"), capture(nom));
  };
  await etape(page, "Étape 1 sur 2 : Crossfader", async () => {
    await rejouer("crossfader");
    await expect(page.getByTestId("calibration-apercu")).toHaveText("Crossfader : de 0 à 15");
  });
  await etape(page, "Étape 2 sur 2 : 5 tours", () => rejouer("platine-horaire"));

  const resultat = page.getByTestId("calibration-resultat");
  await expect(resultat).toHaveText(/^Calibration gardée : Platine à droite · Crossfader de 0 à 15 · \d+ crans par tour$/);
  const garde = (await resultat.textContent())!.replace("Calibration gardée : ", "");
  await page.getByRole("button", { name: "Terminer" }).click();

  await page.reload();
  await ouvrirReglages(page);
  await page.getByRole("button", { name: "Commandes", exact: true }).click();
  await expect(page.getByTestId("calibration-gardee")).toHaveText(`Platine Wii : ${garde}`);
  expect(erreurs).toEqual([]);
});

declare global {
  interface Window {
    fauxHid?: import("./faux-hid").FauxHid;
  }
}
