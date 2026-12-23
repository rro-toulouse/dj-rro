// Partie au clavier dans la page du jeu (PRD M14, ticket 4) : une Partie scriptée lancée depuis le
// menu finit sur l'écran de fin, et Échap ouvre la pause. Le premier test est la fumée de bout en
// bout du jalon (PRD M14, CA-2, ticket 6) : des Notes rendues, le score du HUD qui augmente et
// l'écran de fin. Le dossier du Mix est importé par `<input webkitdirectory>` de l'écran de
// Bibliothèque (PRD M16, ticket 5), qui le choisit ; la Partie joue en temps réel, dans un AudioContext.
//
// Les entrées viennent du script de la Partie golden `taps`, lu par rro_script_parse. Seules ses
// commandes Input sont gardées : le Play vient du menu, l'Euphoria et le Rewind du Judge. Le harnais
// du mode test (`window.rroJeu.scripter`) les recale sur la Song Position de la Partie en cours.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import type { TickJson } from "./partie";
import { entreesDuScript } from "./script";
import { importerDossier } from "./dossier";
import { attendreReglage } from "./reglage-garde";

const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));
const module = new WebAssembly.Module(
  readFileSync(new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url)),
);

/** Les commandes Input du script de la Partie `partie`. */
const entrees = (partie: string) => entreesDuScript(module, readFileSync(golden(`judge/${partie}/script.json`), "utf8"));

function erreursDe(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(m.text());
  });
  return erreurs;
}

/** Ouvre le jeu et lance le Mix golden `taps` depuis le menu. */
async function lancerDepuisLeMenu(page: Page): Promise<void> {
  // Netteté basse : sans carte graphique, la haute ralentit trop une Partie jouée en temps réel.
  await page.goto("/?test&debug&nettete=basse");
  await importerDossier(page, golden("mixes/judge/taps"));
  await expect(page.getByRole("button", { pressed: true }).getByTestId("titre")).toHaveText("Judge Taps");
  // Medium par défaut, que ce Mix n'a pas : la plus proche en dessous. Le script est celui d'Expert.
  await expect(page.getByTestId("difficulte").getByRole("radio", { checked: true })).toContainText("Easy");
  await page.getByTestId("difficulte").getByRole("radio", { name: /^Expert/ }).click();
  await expect(page.getByTestId("difficulte").getByRole("radio", { checked: true })).toContainText("Expert");
  await page.getByRole("button", { name: "Jouer" }).click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
}

/** Le nombre affiché par `id`, écrit en français (`1 234`, espaces fines comprises). */
const nombre = async (page: Page, id: string) => Number((await page.getByTestId(id).textContent())?.replace(/\s/g, ""));

test("CA-2 : une Partie scriptée lancée depuis le menu rend des Notes, fait monter le score et finit sur l'écran de fin", async ({ page }) => {
  const erreurs = erreursDe(page);
  await lancerDepuisLeMenu(page);

  const refusees = await page.evaluate((mots) => window.rroJeu!.scripter(mots), entrees("taps"));
  expect(refusees, "commandes refusées par la file").toBe(0);

  await expect.poll(() => nombre(page, "notes-rendues"), { timeout: 30_000 }).toBeGreaterThan(0);
  await expect.poll(() => nombre(page, "score"), { timeout: 30_000 }).toBeGreaterThan(0);
  await expect(page.getByTestId("fin")).toBeVisible({ timeout: 60_000 });
  // Les jugements de la Partie golden : les entrées tombent sur les Notes, Pre-roll compris.
  const { ticks } = JSON.parse(readFileSync(golden("judge/taps/expected_expert.json"), "utf8")) as { ticks: TickJson[] };
  const attendus = ticks.flatMap((t) => t.results.map((r) => r.kind));
  for (const [id, kind] of [["Perfect", "perfect"], ["Good", "good"], ["Miss", "miss"], ["Stray", "stray"]]) {
    expect(await nombre(page, `fin-${id}`), id).toBe(attendus.filter((k) => k === kind).length);
  }
  expect(await nombre(page, "fin-score")).toBe(ticks.at(-1)!.score);
  await expect(page.getByTestId("debug")).toContainText("Engine Events jetés : 0");

  await page.getByRole("button", { name: "Menu" }).click();
  await expect(page.getByRole("button", { name: "Jouer" })).toBeVisible();
  expect(erreurs).toEqual([]);
});

test("la Difficulté choisie est retenue d'une visite à l'autre", async ({ page }) => {
  await page.goto("/?test");
  await importerDossier(page, golden("mixes/judge/taps"));
  await expect(page.getByTestId("difficulte").getByRole("radio", { checked: true })).toContainText("Easy");
  await page.getByTestId("difficulte").getByRole("radio", { name: /^Expert/ }).click();
  await attendreReglage(page, "difficulte", 5);
  await page.reload();
  await expect(page.getByTestId("difficulte").getByRole("radio", { checked: true })).toContainText("Expert");
});

test("Échap ouvre la pause : Reprendre, puis Quitter ramène au menu", async ({ page }) => {
  const erreurs = erreursDe(page);
  await lancerDepuisLeMenu(page);

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pause")).toBeVisible();
  await page.getByRole("button", { name: "Reprendre" }).click();
  await expect(page.getByTestId("pause")).toBeHidden();

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Quitter" }).click();
  await expect(page.getByRole("button", { name: "Jouer" })).toBeVisible();
  expect(erreurs).toEqual([]);
});
