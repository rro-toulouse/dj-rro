// L'export et l'import de la sauvegarde dans Chrome (PRD M16, ticket 6), depuis l'écran des
// réglages. CA-3 : un export suivi d'un import, dans un profil vierge (un nouveau contexte du
// navigateur), redonne le même état : la base IndexedDB et les fichiers des Mix dans l'OPFS.

import { strToU8, zipSync } from "fflate";
import { expect, test, type Page } from "@playwright/test";

/** Une sauvegarde vide, à la version `version`. */
const sauvegarde = (name: string, version: number) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(zipSync({ "sauvegarde.json": strToU8(JSON.stringify({ version })) })),
});

async function ouvrir(page: Page): Promise<void> {
  await page.goto("/?test");
  await page.waitForFunction(() => window.rroJeu !== undefined, undefined, { timeout: 60_000 });
  await page.evaluate(() => window.rroJeu!.bibliotheque);
}

/** L'état du profil : chaque magasin d'IndexedDB, et chaque fichier de l'OPFS avec son SHA-256. */
async function etat(page: Page): Promise<unknown> {
  return page.evaluate(async () => {
    const { Stockage } = await import("/src/sauvegarde/stockage.ts" as string);
    const stockage = await Stockage.ouvrir();
    const enregistrements = (await stockage.tousLesEnregistrements()) as { partie: string; donnees: Uint8Array }[];
    const base = {
      scores: await stockage.tousLesScores(),
      enregistrements: enregistrements.map((e) => ({ partie: e.partie, donnees: [...e.donnees] })),
      reglages: await stockage.tousLesReglages(),
      bibliotheque: await stockage.mixes(),
    };
    stockage.fermer();
    const fichiers: Record<string, string> = {};
    const parcourir = async (dossier: FileSystemDirectoryHandle, prefixe: string) => {
      for await (const entree of dossier.values()) {
        if (entree.kind === "file") {
          const octets = await (await (entree as FileSystemFileHandle).getFile()).arrayBuffer();
          const hache = new Uint8Array(await crypto.subtle.digest("SHA-256", octets));
          fichiers[prefixe + entree.name] = [...hache].map((o) => o.toString(16).padStart(2, "0")).join("");
        } else {
          await parcourir(entree as FileSystemDirectoryHandle, `${prefixe}${entree.name}/`);
        }
      }
    };
    await parcourir(await navigator.storage.getDirectory(), "");
    return { base, fichiers };
  });
}

/** Un profil joué : un Mix importé, une Partie finie avec son Enregistrement, un volume réglé. */
async function remplir(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const { Stockage } = await import("/src/sauvegarde/stockage.ts" as string);
    const { Bibliotheque } = await import("/src/bibliotheque/bibliotheque.ts" as string);
    const { JugePage } = await import("/src/partie/juge-page.ts" as string);
    const index = (await (await fetch("/golden/index.json")).json()) as string[];
    const prefixe = "mixes/judge/taps/";
    const source = new Map<string, Blob>();
    for (const chemin of index.filter((c) => c.startsWith(prefixe))) {
      source.set(chemin.slice(prefixe.length), await (await fetch(`/golden/${chemin}`)).blob());
    }
    const stockage = await Stockage.ouvrir();
    const bibliotheque = await Bibliotheque.ouvrir(JugePage.compiler("/rro_page.wasm"), { stockage });
    const { entree } = await bibliotheque.importer(source);
    await stockage.enregistrerPartie(
      { partie: crypto.randomUUID(), empreinteChart: entree.charts[0].empreinteChart, score: 1234, finieLe: Date.now() },
      Uint8Array.from([120, 156, 3, 0, 0, 0, 0, 1]),
    );
    await stockage.ecrireReglage("volume", 40);
    stockage.fermer();
  });
}

async function ouvrirReglages(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByRole("button", { name: "Sauvegarde", exact: true }).click();
  await expect(page.getByTestId("sauvegarde")).toBeVisible();
}

test("CA-3 : un export suivi d'un import dans un profil vierge redonne le même état", async ({ page, browser }) => {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  await ouvrir(page);
  await remplir(page);
  const avant = await etat(page);
  expect(Object.keys((avant as { fichiers: object }).fichiers).some((c) => c.startsWith("mixes/"))).toBe(true);

  await ouvrirReglages(page);
  await page.getByTestId("export-mixes").check();
  const telechargement = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exporter la sauvegarde" }).click();
  const zip = await (await telechargement).path();
  expect((await telechargement).suggestedFilename()).toMatch(/^dj-rro-sauvegarde-.*\.zip$/);

  const vierge = await browser.newContext();
  const autre = await vierge.newPage();
  autre.on("pageerror", (e) => erreurs.push(e.message));
  await ouvrir(autre);
  await ouvrirReglages(autre);
  await autre.getByTestId("import-sauvegarde").setInputFiles(zip);
  await expect(autre.getByTestId("sauvegarde-message")).toHaveText("Sauvegarde importée.", { timeout: 30_000 });
  // Les réglages importés s'appliquent tout de suite.
  await autre.getByRole("button", { name: "Son", exact: true }).click();
  await expect(autre.getByTestId("volume-valeur")).toHaveText("40 %");
  await autre.getByRole("button", { name: "Sauvegarde", exact: true }).click();

  expect(await etat(autre)).toEqual(avant);

  // Dans un profil non vierge, le joueur choisit : la fusion d'une même sauvegarde ne change rien.
  await autre.getByTestId("import-sauvegarde").setInputFiles(zip);
  await autre.getByRole("button", { name: "Fusionner" }).click();
  await expect(autre.getByTestId("sauvegarde-message")).toHaveText("Sauvegarde importée.", { timeout: 30_000 });
  expect(await etat(autre)).toEqual(avant);
  await vierge.close();
  expect(erreurs).toEqual([]);
});

test("« Remplacer tout » demande une confirmation ; une sauvegarde plus récente est refusée", async ({ page }) => {
  await ouvrir(page);
  await remplir(page);
  await ouvrirReglages(page);
  await page.getByTestId("import-sauvegarde").setInputFiles(sauvegarde("future.zip", 99));
  await expect(page.getByTestId("sauvegarde-erreur")).toContainText("plus récente");

  await page.getByTestId("import-sauvegarde").setInputFiles(sauvegarde("vide.zip", 1));
  await page.getByRole("button", { name: "Remplacer tout" }).click();
  await expect(page.getByTestId("sauvegarde-message")).toContainText("Confirmer");
  await page.getByRole("button", { name: "Confirmer le remplacement" }).click();
  await expect(page.getByTestId("sauvegarde-message")).toHaveText("Sauvegarde importée.");
  await page.getByRole("button", { name: "Son", exact: true }).click();
  await expect(page.getByTestId("volume-valeur")).toHaveText("100 %");
  const { base } = (await etat(page)) as { base: { scores: unknown[]; bibliotheque: unknown[] } };
  expect(base.scores).toEqual([]);
  // La sauvegarde ne porte pas de Mix : la Bibliothèque reste.
  expect(base.bibliotheque).toHaveLength(1);
});
