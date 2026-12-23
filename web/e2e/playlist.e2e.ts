// Les Playlists dans Chrome (PRD M17, ticket 7), sur la fixture des Mix livrés que le serveur de dev
// sert sous /content-test/ (Judge Taps : Easy et Expert ; Effets : Expert seul). CA-4 : une Playlist
// de trois Mix (un Mix y figure deux fois) se joue d'affilée, à une seule Difficulté, celle que tous
// ses Mix possèdent, avec un score total. Les Mix livrés se téléchargent avant la première Partie ;
// entre deux Parties, l'écran intermédiaire montre le score et le cumul. Le Passage de Playlist est
// enregistré avec ses trois Parties, et l'écran de la Playlist affiche le meilleur total.
//
// Les Parties de Judge Taps sont jouées par le script de la Partie golden `taps`, recalé par le
// harnais du mode test (`window.rroJeu.scripter`) ; celle d'Effets, sans entrée.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { entreesDuScript } from "./script";

const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));
const module = new WebAssembly.Module(
  readFileSync(new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url)),
);
const TAPS = entreesDuScript(module, readFileSync(golden("judge/taps/script.json"), "utf8"));

function erreursDe(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(m.text());
  });
  return erreurs;
}

/** Le nombre affiché par `id`, écrit en français (`1 234`, espaces fines comprises). */
const nombre = async (page: Page, id: string) => Number((await page.getByTestId(id).textContent())?.replace(/\s/g, ""));

/** `n` tel que le jeu l'écrit en français. */
const ecrit = (n: number) => new Intl.NumberFormat("fr-FR").format(n);

/** Les Passages de Playlist et les scores de l'IndexedDB du joueur. */
async function stockage(page: Page): Promise<{ passages: { difficulte: string; parties: string[]; total: number }[]; scores: { partie: string; score: number }[] }> {
  return page.evaluate(async () => {
    const { Stockage } = await import("/src/sauvegarde/stockage.ts" as string);
    const s = await Stockage.ouvrir();
    const passages = await s.tousLesPassages();
    const scores = await s.tousLesScores();
    s.fermer();
    return { passages, scores };
  });
}

/** Attend la Partie `rang` de la Playlist, la joue (scriptée si `script`), et rend son score. */
async function jouer(page: Page, rang: string, script: number[] | null): Promise<number> {
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 60_000 });
  if (script) {
    expect(await page.evaluate((mots) => window.rroJeu!.scripter(mots), script)).toBe(0);
  }
  await expect(page.getByTestId("fin")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("playlist-rang")).toHaveText(rang);
  return nombre(page, "fin-score");
}

test("CA-4 : une Playlist de trois Mix se joue d'affilée, à une seule Difficulté, avec un score total", async ({ page }) => {
  test.setTimeout(240_000);
  const erreurs = erreursDe(page);
  await page.goto("/?test&contenu=/content-test/");
  await page.waitForFunction(() => window.rroJeu !== undefined, undefined, { timeout: 60_000 });
  await expect(page.getByTestId("titre")).toHaveText(["Effets", "Judge Taps"], { timeout: 30_000 });

  // Création : Judge Taps, Effets, puis Judge Taps de nouveau.
  await page.getByRole("button", { name: "Playlists" }).click();
  await page.getByRole("button", { name: "Nouvelle Playlist" }).click();
  await page.getByTestId("nom-playlist").fill("Soirée");
  await page.getByTestId("nom-playlist").press("Enter");
  for (const titre of ["Judge Taps", "Effets", "Judge Taps"]) {
    await page.getByTestId("mix-a-ajouter").selectOption({ label: titre });
    await page.getByRole("button", { name: "Ajouter" }).click();
  }
  await expect(page.getByTestId("mix-playlist").getByTestId("titre")).toHaveText(["Judge Taps", "Effets", "Judge Taps"]);
  await expect(page.getByTestId("playlist").getByTestId("nom")).toHaveText(["Soirée"]);

  // Seule Expert est commune aux deux Mix.
  await expect(page.getByTestId("difficulte-playlist").getByRole("radio")).toHaveText([/Expert/]);
  await expect(page.getByTestId("meilleur-total-expert")).toHaveText("–");

  // Lancement : les Mix livrés se téléchargent d'abord.
  await page.getByRole("button", { name: "Lancer" }).click();
  const premier = await jouer(page, "1 / 3", TAPS);
  expect(premier).toBeGreaterThan(0);
  await expect(page.getByTestId("playlist-cumul")).toHaveText(ecrit(premier));

  await page.getByRole("button", { name: "Suivant" }).click();
  const deuxieme = await jouer(page, "2 / 3", null);
  await expect(page.getByTestId("playlist-cumul")).toHaveText(ecrit(premier + deuxieme));

  await page.getByRole("button", { name: "Suivant" }).click();
  const troisieme = await jouer(page, "3 / 3", TAPS);
  const total = premier + deuxieme + troisieme;
  await expect(page.getByTestId("playlist-cumul")).toHaveText(ecrit(total));
  await expect(page.getByRole("button", { name: "Suivant" })).toHaveCount(0);

  // Le Passage regroupe les trois Parties, chacune avec son score.
  await expect.poll(async () => (await stockage(page)).passages.length, { timeout: 10_000 }).toBe(1);
  const { passages, scores } = await stockage(page);
  expect(passages[0]).toMatchObject({ difficulte: "expert", total });
  expect(passages[0].parties.map((id) => scores.find((s) => s.partie === id)?.score)).toEqual([premier, deuxieme, troisieme]);

  await page.getByRole("button", { name: "Playlists" }).click();
  await expect(page.getByTestId("meilleur-total-expert")).toHaveText(ecrit(total));
  expect(erreurs).toEqual([]);
});

test("un abandon ne laisse que les Parties finies, sans Passage", async ({ page }) => {
  test.setTimeout(180_000);
  const erreurs = erreursDe(page);
  await page.goto("/?test&contenu=/content-test/");
  await page.waitForFunction(() => window.rroJeu !== undefined, undefined, { timeout: 60_000 });
  await expect(page.getByTestId("titre")).toHaveText(["Effets", "Judge Taps"], { timeout: 30_000 });

  await page.getByRole("button", { name: "Playlists" }).click();
  await page.getByRole("button", { name: "Nouvelle Playlist" }).click();
  for (const titre of ["Judge Taps", "Judge Taps"]) {
    await page.getByTestId("mix-a-ajouter").selectOption({ label: titre });
    await page.getByRole("button", { name: "Ajouter" }).click();
  }
  // Judge Taps a Easy et Expert : Easy proposée, sans Medium. Le script est celui d'Expert.
  await expect(page.getByTestId("difficulte-playlist").getByRole("radio")).toHaveText([/Easy/, /Expert/]);
  await expect(page.getByTestId("difficulte-playlist").getByRole("radio", { checked: true })).toContainText("Easy");
  await page.getByTestId("difficulte-playlist").getByRole("radio", { name: /^Expert/ }).click();
  await page.getByRole("button", { name: "Lancer" }).click();
  await jouer(page, "1 / 2", TAPS);
  await page.getByRole("button", { name: "Abandonner" }).click();
  await expect(page.getByRole("button", { name: "Lancer" })).toBeVisible();

  await expect.poll(async () => (await stockage(page)).scores.length).toBe(1);
  expect((await stockage(page)).passages).toEqual([]);
  expect(erreurs).toEqual([]);
});
