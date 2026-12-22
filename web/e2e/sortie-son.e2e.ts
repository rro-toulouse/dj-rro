// Sortie son absente (issue #299) : quand Chrome ne reconnaît pas la sortie son, l'AudioContext ne
// démarre pas. Le test le simule en remplaçant `AudioContext.prototype.resume` par une suspension :
// la Partie lancée depuis le menu revient au menu avec le message, au lieu de rester figée.

import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { importerDossier } from "./dossier";

const MESSAGE = "Aucune sortie son : vérifie le périphérique audio de Chrome, puis relance la Partie.";
const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));

async function lancerDepuisLeMenu(page: Page): Promise<void> {
  await page.goto("/?test");
  await importerDossier(page, golden("mixes/judge/taps"));
  const jouer = page.getByRole("button", { name: "Jouer" });
  await expect(jouer).toBeEnabled({ timeout: 30_000 });
  await jouer.click();
}

test("un AudioContext suspendu après resume() ramène au menu avec le message", async ({ page }) => {
  await page.addInitScript(() => {
    AudioContext.prototype.resume = function (this: AudioContext) {
      return this.suspend();
    };
  });
  await lancerDepuisLeMenu(page);

  await expect(page.getByRole("alert").filter({ hasText: MESSAGE })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Jouer" })).toBeVisible();
});

test("une Output Clock figée, resume() sans réponse, ramène au menu avec le message", async ({ page }) => {
  await page.addInitScript(() => {
    AudioContext.prototype.resume = function (this: AudioContext) {
      void this.suspend();
      return new Promise<void>(() => {});
    };
  });
  await lancerDepuisLeMenu(page);

  await expect(page.getByRole("alert").filter({ hasText: MESSAGE })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Jouer" })).toBeVisible();
});

test("une Partie qui joue ne donne pas le message", async ({ page }) => {
  await lancerDepuisLeMenu(page);

  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
  // Au-delà du délai de la veille (1,5 s) : la Partie joue toujours.
  await page.waitForTimeout(3000);
  await expect(page.getByTestId("hud")).toBeVisible();
  await expect(page.getByText(MESSAGE)).toHaveCount(0);
});
