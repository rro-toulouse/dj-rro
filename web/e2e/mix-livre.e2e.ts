// Les Mix livrés dans Chrome (PRD M17, ticket 3), sur la fixture que le serveur de dev sert sous
// /content-test/ (e2e/contenu/, Mix golden), donnée au jeu par le réglage `contenu` : CA-7, dans un profil vierge, la Bibliothèque liste les Mix
// livrés ; un Mix livré se télécharge dans le vrai OPFS, se joue, et se retélécharge après
// suppression. Chaque test de Playwright part d'un profil vierge.

import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const manifeste = JSON.parse(readFileSync(new URL("contenu/manifeste.json", import.meta.url), "utf8")) as { mixes: { slug: string; empreinte: string }[] };
const TAPS = manifeste.mixes.find((m) => m.slug === "judge-taps")!;

const ligne = (page: Page, titre: string) => page.getByTestId("mix").filter({ has: page.getByTestId("titre").getByText(titre, { exact: true }) });

function erreursDe(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(m.text());
  });
  return erreurs;
}

/** Les dossiers de mixes/ dans l'OPFS et les entrées de la Bibliothèque, avec leur origine. */
async function cache(page: Page): Promise<{ dossiers: string[]; entrees: { empreinte: string; origine?: string }[] }> {
  return page.evaluate(async () => {
    const opfs = await navigator.storage.getDirectory();
    const dossiers: string[] = [];
    try {
      for await (const nom of (await opfs.getDirectoryHandle("mixes")).keys()) dossiers.push(nom);
    } catch {
      // Pas encore de mixes/.
    }
    const { Stockage } = await import("/src/sauvegarde/stockage.ts" as string);
    const stockage = await Stockage.ouvrir();
    const entrees = ((await stockage.mixes()) as { empreinte: string; origine?: string }[]).map(({ empreinte, origine }) => ({ empreinte, origine }));
    stockage.fermer();
    return { dossiers, entrees };
  });
}

/** Ouvre le panneau « Actions » du Mix choisi, et y prend `action`. */
async function agir(page: Page, action: string): Promise<void> {
  await page.getByRole("button", { name: "Actions" }).click();
  await page.getByTestId("actions").getByRole("button", { name: action, exact: true }).click();
}

test("CA-7 : dans un profil vierge, les Mix livrés sont listés ; l'un se télécharge, se joue, et se retélécharge après suppression", async ({ page }) => {
  const erreurs = erreursDe(page);
  await page.goto("/?test&contenu=/content-test/");
  await page.waitForFunction(() => window.rroJeu !== undefined, undefined, { timeout: 60_000 });

  // Listés sans rien télécharger, avec leur taille.
  await expect(page.getByTestId("titre")).toHaveText(["Effets", "Judge Taps"], { timeout: 30_000 });
  await expect(ligne(page, "Judge Taps").getByTestId("a-telecharger")).toHaveText("1,3 Mo");
  await page.getByRole("button", { name: "Actions" }).click();
  await expect(page.getByTestId("actions")).toBeVisible();
  await expect(page.getByRole("button", { name: "Supprimer" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  expect(await cache(page)).toEqual({ dossiers: [], entrees: [] });

  // Le premier choix le télécharge ; il se joue ensuite.
  await ligne(page, "Judge Taps").getByRole("button", { name: /^Judge Taps/ }).click();
  await expect(page.getByRole("button", { name: "Jouer" })).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId("fiche").getByTestId("duree")).toHaveText("0:16");
  expect(await cache(page)).toEqual({ dossiers: [TAPS.empreinte], entrees: [{ empreinte: TAPS.empreinte, origine: "livre" }] });
  await expect(page.getByTestId("difficulte").getByRole("radio", { checked: true })).toContainText("Easy");
  await page.getByRole("button", { name: "Jouer" }).click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => Number(await page.getByTestId("notes-rendues").textContent()), { timeout: 30_000 }).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Quitter" }).click();

  // Supprimé : le cache est vidé, le Mix reste listé.
  await agir(page, "Supprimer");
  await expect(page.getByTestId("confirmation")).toContainText("retiré du cache");
  await page.getByRole("button", { name: "Confirmer la suppression" }).click();
  await expect(ligne(page, "Judge Taps").getByTestId("a-telecharger")).toHaveText("1,3 Mo");
  expect(await cache(page)).toEqual({ dossiers: [], entrees: [] });

  // Choisi de nouveau, il se retélécharge.
  await ligne(page, "Judge Taps").getByRole("button", { name: /^Judge Taps/ }).click();
  await expect(page.getByRole("button", { name: "Jouer" })).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId("fiche").getByTestId("duree")).toHaveText("0:16");
  expect(await cache(page)).toEqual({ dossiers: [TAPS.empreinte], entrees: [{ empreinte: TAPS.empreinte, origine: "livre" }] });
  await expect(page.getByRole("button", { name: "Jouer" })).toBeEnabled();
  expect(erreurs).toEqual([]);
});

test("un navigateur qui n'écrit pas dans l'OPFS est prévenu avant tout téléchargement", async ({ page }) => {
  // Comme Safari avant la version 26.
  await page.addInitScript(() => {
    delete (FileSystemFileHandle.prototype as { createWritable?: unknown }).createWritable;
  });
  const audio: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith(`/content-test/${TAPS.empreinte}/`)) audio.push(r.url());
  });
  await page.goto("/?test&contenu=/content-test/");
  await page.waitForFunction(() => window.rroJeu !== undefined, undefined, { timeout: 60_000 });
  await ligne(page, "Judge Taps").getByRole("button", { name: /^Judge Taps/ }).click();

  await expect(page.getByText(/^Ce navigateur est trop ancien pour garder et jouer un Mix/)).toBeVisible({ timeout: 30_000 });
  expect(audio).toEqual([]);
  expect((await cache(page)).entrees).toEqual([]);
});
