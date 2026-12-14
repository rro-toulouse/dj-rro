// Page du jeu (PRD M14, ticket 3) : la scène Three.js se charge sans erreur dans la console, et le
// compteur de Notes rendues, exposé en mode test, augmente pendant la lecture de la Timeline de
// démonstration (réglage `demo`). Le rendu lui-même se compare à l'œil puis par images de référence (ticket 6).

import { expect, test } from "@playwright/test";

test("la page du jeu se charge sans erreur et rend des Notes pendant la lecture", async ({ page }) => {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(m.text());
  });
  await page.goto("/?demo&test");
  const compteur = page.getByTestId("notes-rendues");

  await expect(compteur).toBeVisible();
  await expect.poll(async () => Number(await compteur.textContent()), { timeout: 30_000 }).toBeGreaterThan(0);
  const premier = Number(await compteur.textContent());
  await expect.poll(async () => Number(await compteur.textContent()), { timeout: 30_000 }).toBeGreaterThan(premier);
  await expect(page.getByRole("alert")).toBeEmpty();
  expect(erreurs).toEqual([]);
});
