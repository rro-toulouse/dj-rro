// La Bibliothèque dans Chrome (PRD M16, ticket 2) : l'import d'un Mix dans le vrai OPFS et la vraie
// base IndexedDB. CA-8 : un import interrompu à chaque étape (fautes injectées : l'import reste
// suspendu, puis la page est rechargée) ne laisse, après le nettoyage du démarrage, ni dossier
// orphelin ni entrée sans fichiers. Les modules sont importés par le serveur de dev de Vite.
//
// L'écran de Bibliothèque (ticket 5) : CA-2, après un rechargement, on retrouve les Mix, les scores et
// les réglages, mapping du clavier compris ; la suppression confirmée efface les fichiers et garde les
// scores. Le score est écrit par la façade du stockage, comme une Partie finie l'écrit (jeu.ts) :
// une vraie Partie jusqu'au bout est l'affaire de menu-partie.e2e.ts.

import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { importerDossier } from "./dossier";

const MIXES = fileURLToPath(new URL("../../engine/tests/golden/mixes/", import.meta.url));

/** Ce que l'OPFS et la Bibliothèque contiennent. */
interface Etat {
  /** Les dossiers de la racine de l'OPFS. */
  racine: string[];
  /** Les dossiers de mixes/. */
  dossiers: string[];
  /** Les Empreintes des entrées de la Bibliothèque. */
  entrees: string[];
  /** Les dossiers de import/. */
  imports: string[];
}

/** Le jeu, sans Mix livré : ces tests partent d'une Bibliothèque vide, quel que soit content/. */
async function ouvrir(page: Page): Promise<void> {
  await page.goto("/?test&contenu=/content-vide/");
  await page.waitForFunction(() => window.rroJeu !== undefined, undefined, { timeout: 60_000 });
  await page.evaluate(() => window.rroJeu!.bibliotheque);
}

async function etat(page: Page): Promise<Etat> {
  return page.evaluate(async () => {
    const opfs = await navigator.storage.getDirectory();
    const noms = async (dossier: FileSystemDirectoryHandle) => {
      const liste: string[] = [];
      for await (const entree of dossier.values()) liste.push(entree.name);
      return liste.sort();
    };
    const { Stockage } = await import("/src/sauvegarde/stockage.ts" as string);
    const stockage = await Stockage.ouvrir();
    const entrees = ((await stockage.mixes()) as { empreinte: string }[]).map((e) => e.empreinte).sort();
    stockage.fermer();
    const racine = await noms(opfs);
    const sous = async (nom: string) => (racine.includes(nom) ? noms(await opfs.getDirectoryHandle(nom)) : []);
    return { racine, dossiers: await sous("mixes"), entrees, imports: await sous("import") };
  });
}

/**
 * Lance, dans la page, l'import du golden `nom` (servi par /golden/), suspendu pour toujours après
 * l'étape `etape` ; rend la main une fois l'étape atteinte.
 */
async function importerSuspendu(page: Page, nom: string, etape: string): Promise<void> {
  await page.evaluate(
    async ({ nom, etape }) => {
      const { Bibliotheque } = await import("/src/bibliotheque/bibliotheque.ts" as string);
      const { JugePage } = await import("/src/partie/juge-page.ts" as string);
      const index = (await (await fetch("/golden/index.json")).json()) as string[];
      const prefixe = `mixes/${nom}/`;
      const source = new Map<string, Blob>();
      for (const chemin of index.filter((c) => c.startsWith(prefixe))) {
        source.set(chemin.slice(prefixe.length), await (await fetch(`/golden/${chemin}`)).blob());
      }
      await new Promise<void>((atteinte) => {
        void Bibliotheque.ouvrir(JugePage.compiler("/rro_page.wasm"), {
          apres: (e: string) => {
            if (e === etape) {
              atteinte();
              return new Promise(() => {});
            }
          },
        }).then((b: { importer(s: Map<string, Blob>): Promise<unknown> }) => b.importer(source));
      });
    },
    { nom, etape },
  );
}

const mixJson = (page: Page) => page.getByTestId("mix-json");

test("Import mix.json : le titre et l'artiste saisis sont ceux de la Bibliothèque, et un second Import les repropose", async ({ page }) => {
  await ouvrir(page);
  await page.getByTestId("dossier-mix").setInputFiles(join(MIXES, "judge/taps"));
  await expect(page.getByTestId("mix-json-titre")).toHaveValue("Judge Taps", { timeout: 30_000 });
  await expect(page.getByTestId("mix-json-deja")).toBeHidden();
  await page.getByTestId("mix-json-titre").fill("Renommé");
  await page.getByTestId("mix-json-artiste").fill("Moi");
  await mixJson(page).getByRole("button", { name: "Ajouter à la Bibliothèque" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Renommé", { timeout: 30_000 });
  await expect(page.getByTestId("fiche")).toContainText("Moi");
  await expect(page.getByTestId("difficulte").getByRole("radio", { checked: true })).toContainText("Easy");

  const { racine, dossiers, entrees, imports } = await etat(page);
  expect(imports).toEqual([]);
  expect(racine).toContain("mixes");
  expect(dossiers).toEqual(entrees);
  expect(entrees).toHaveLength(1);

  await page.getByTestId("dossier-mix").setInputFiles(join(MIXES, "judge/taps"));
  await expect(page.getByTestId("mix-json-titre")).toHaveValue("Renommé", { timeout: 30_000 });
  await expect(page.getByTestId("mix-json-artiste")).toHaveValue("Moi");
  await expect(page.getByTestId("mix-json-deja")).toBeVisible();
  await mixJson(page).getByRole("button", { name: "Annuler" }).click();
  await expect(mixJson(page)).toBeHidden();
  await expect(page.getByTestId("mix")).toHaveCount(1);
});

test("annuler la saisie d'un mix.json n'ajoute rien", async ({ page }) => {
  await ouvrir(page);
  await page.getByTestId("dossier-mix").setInputFiles(join(MIXES, "judge/taps"));
  await mixJson(page).getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByTestId("bibliotheque-vide")).toBeVisible();
  expect(await etat(page)).toMatchObject({ dossiers: [], entrees: [] });
});

test("le contrôle et l'ajout d'un mix.json passent par l'écran d'attente, en plein écran", async ({ page }) => {
  await ouvrir(page);
  // L'écran est bref : on relève chacune de ses apparitions.
  await page.evaluate(() => {
    const vues: string[] = [];
    let presente = false;
    Object.assign(window, { attentes: vues });
    new MutationObserver(() => {
      const attente = document.querySelector('[data-testid="attente"]');
      if (attente && !presente) {
        const { width, height } = attente.getBoundingClientRect();
        vues.push(`${width === innerWidth && height === innerHeight} ${attente.textContent!.trim()}`);
      }
      presente = attente !== null;
    }).observe(document.body, { subtree: true, childList: true });
  });

  await importerDossier(page, join(MIXES, "judge/taps"));
  await expect(page.getByTestId("mix")).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByTestId("attente")).toBeHidden();

  expect(await page.evaluate(() => (window as unknown as { attentes: string[] }).attentes)).toEqual([
    "true Import de « taps »…",
    "true Import de « Judge Taps »…",
  ]);
});

test("PRD M17 : l'auteur et la licence de mix.json s'affichent dans les actions du Mix", async ({ page }, info) => {
  await ouvrir(page);
  const dossier = info.outputPath("taps");
  // Fichier par fichier : `cpSync` se trompe de chemin sous Windows quand il a des accents.
  mkdirSync(dossier, { recursive: true });
  for (const nom of readdirSync(join(MIXES, "judge/taps"))) copyFileSync(join(MIXES, "judge/taps", nom), join(dossier, nom));
  const licence = { spdx: "CC-BY-SA-4.0", auteur: "Une Artiste", source: "https://exemple.org/morceau" };
  writeFileSync(join(dossier, "mix.json"), JSON.stringify({ format: 1, title: "Avec licence", artist: "A", licence }));
  await importerDossier(page, dossier);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Avec licence", { timeout: 30_000 });
  // Elle est dans « Actions » : la fiche ne montre que l'artiste et la durée.
  await expect(page.getByTestId("fiche").getByTestId("duree")).toHaveText("0:16");
  await expect(page.getByTestId("licence")).toHaveCount(0);
  await page.getByRole("button", { name: "Actions" }).click();
  await expect(page.getByTestId("actions").getByTestId("licence")).toHaveText("Une Artiste · CC-BY-SA-4.0");
});

for (const etape of ["ecrit", "valide", "deplace"]) {
  test(`CA-8 : un import interrompu après « ${etape} » ne laisse rien d'incohérent après le nettoyage`, async ({ page }) => {
    await ouvrir(page);
    await importerDossier(page, join(MIXES, "judge/tenue"));
    await expect(page.getByRole("button", { pressed: true }).getByTestId("titre")).toHaveText("Judge Tenue", { timeout: 30_000 });
    await importerSuspendu(page, "judge/taps", etape);
    // Avant le nettoyage, l'import interrompu a laissé un dossier sans entrée.
    const avant = await etat(page);
    expect(avant.imports.length + avant.dossiers.length).toBeGreaterThan(avant.entrees.length);

    await ouvrir(page);

    const apres = await etat(page);
    expect(apres.racine).not.toContain("import");
    expect(apres.dossiers).toEqual(apres.entrees);
    expect(apres.entrees).toHaveLength(1);
  });
}

test("CA-8 : une entrée dont les fichiers ont disparu est retirée au démarrage, avec un message", async ({ page }) => {
  await ouvrir(page);
  await importerDossier(page, join(MIXES, "judge/taps"));
  await expect(page.getByRole("button", { pressed: true }).getByTestId("titre")).toHaveText("Judge Taps", { timeout: 30_000 });
  await page.evaluate(async () => {
    const mixes = await (await navigator.storage.getDirectory()).getDirectoryHandle("mixes");
    for await (const nom of mixes.keys()) await mixes.removeEntry(nom, { recursive: true });
  });

  await ouvrir(page);

  await expect(page.getByTestId("avis")).toContainText("Judge Taps");
  expect(await etat(page)).toMatchObject({ dossiers: [], entrees: [] });
});

/** Écrit, par la façade du stockage, un score pour le Chart `difficulte` du Mix de titre `titre`. */
async function ajouterScore(page: Page, titre: string, difficulte: string, score: number): Promise<void> {
  await page.evaluate(
    async ({ titre, difficulte, score }) => {
      const { Stockage } = await import("/src/sauvegarde/stockage.ts" as string);
      const stockage = await Stockage.ouvrir();
      const mixes = (await stockage.mixes()) as { titre: string; charts: { difficulte: string; empreinteChart: string }[] }[];
      const chart = mixes.find((m) => m.titre === titre)!.charts.find((c) => c.difficulte === difficulte)!;
      await stockage.ajouterScore({ partie: crypto.randomUUID(), empreinteChart: chart.empreinteChart, score, finieLe: Date.now() });
      stockage.fermer();
    },
    { titre, difficulte, score },
  );
}

const ligne = (page: Page, titre: string) => page.getByTestId("mix").filter({ has: page.getByTestId("titre").getByText(titre, { exact: true }) });

/** Ouvre le panneau « Actions » du Mix choisi, et y prend `action`. */
async function agir(page: Page, action: string): Promise<void> {
  await page.getByRole("button", { name: "Actions" }).click();
  await page.getByTestId("actions").getByRole("button", { name: action, exact: true }).click();
}

test("CA-2 : après un rechargement, on retrouve les Mix, les scores et les réglages, mapping du clavier compris", async ({ page }) => {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  await ouvrir(page);
  await expect(page.getByTestId("bibliotheque-vide")).toBeVisible();
  await importerDossier(page, join(MIXES, "judge/tenue"));
  await expect(page.getByRole("button", { pressed: true }).getByTestId("titre")).toHaveText("Judge Tenue", { timeout: 30_000 });
  await importerDossier(page, join(MIXES, "judge/taps"));
  await expect(page.getByRole("button", { pressed: true }).getByTestId("titre")).toHaveText("Judge Taps", { timeout: 30_000 });
  await ajouterScore(page, "Judge Taps", "expert", 12_345);
  await ajouterScore(page, "Judge Taps", "expert", 678);
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByRole("button", { name: "Commandes", exact: true }).click();
  await page.getByRole("button", { name: "Touches du clavier", exact: true }).click();
  await page.getByTestId("touche-green").click();
  await page.keyboard.press("KeyS");
  await expect(page.getByTestId("touche-green")).toHaveText(/^(S|KeyS)$/);
  await page.getByRole("button", { name: "Retour" }).click();

  await page.reload();
  await ouvrir(page);

  await expect(page.getByTestId("titre")).toHaveText(["Judge Taps", "Judge Tenue"]);
  await ligne(page, "Judge Taps").getByRole("button", { name: /^Judge Taps/ }).click();
  const fiche = page.getByTestId("fiche");
  await expect(fiche.getByTestId("meilleur-expert")).toHaveText("12 345");
  await expect(fiche.getByTestId("meilleur-easy")).toHaveText("–");
  await expect(fiche.getByTestId("duree")).toHaveText("0:16");
  // Medium par défaut, que ce Mix n'a pas : la plus proche en dessous.
  await expect(page.getByTestId("difficulte").getByRole("radio", { checked: true })).toContainText("Easy");
  await expect(page.getByRole("button", { name: "Jouer" })).toBeEnabled();
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByRole("button", { name: "Commandes", exact: true }).click();
  await page.getByRole("button", { name: "Touches du clavier", exact: true }).click();
  await expect(page.getByTestId("touche-green")).toHaveText(/^(S|KeyS)$/);
  await expect(page.getByTestId("touche-red")).toHaveText(/^(A|KeyA)$/);
  expect(erreurs).toEqual([]);
});

test("Supprimer, confirmé, efface les fichiers du Mix et garde ses scores, qui reviennent au réimport", async ({ page }) => {
  await ouvrir(page);
  await importerDossier(page, join(MIXES, "judge/taps"));
  await expect(ligne(page, "Judge Taps")).toBeVisible({ timeout: 30_000 });
  await ajouterScore(page, "Judge Taps", "expert", 4_200);

  await agir(page, "Supprimer");
  await expect(page.getByTestId("confirmation")).toContainText("Judge Taps");
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByTestId("confirmation")).toBeHidden();
  await expect(ligne(page, "Judge Taps")).toBeVisible();

  await agir(page, "Supprimer");
  await page.getByRole("button", { name: "Confirmer la suppression" }).click();
  await expect(page.getByTestId("bibliotheque-vide")).toBeVisible();
  await expect(page.getByRole("button", { name: "Jouer" })).toBeDisabled();
  expect(await etat(page)).toMatchObject({ dossiers: [], entrees: [] });

  await importerDossier(page, join(MIXES, "judge/taps"));
  await expect(page.getByTestId("fiche").getByTestId("meilleur-expert")).toHaveText("4 200", { timeout: 30_000 });
});
