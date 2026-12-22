// Réglages persistants (PRD M16, ticket 4) : le volume général règle l'amplitude de la sortie, par
// un GainNode après l'AudioWorklet ; les réglages survivent à un rechargement (partie de CA-2). Que
// le volume s'entende reste manuel (CA-10).

import { expect, test } from "@playwright/test";

test("le volume général règle l'amplitude de la sortie, hors du moteur", async ({ page }) => {
  await page.goto("/banc.html");

  const cretes = await page.evaluate(async () => {
    const chemin = "/e2e/volume.ts";
    const harnais = (await import(/* @vite-ignore */ chemin)) as typeof import("./volume");
    return {
      plein: await harnais.creteDuRendu("mixes/sinus-3-lanes/", 100),
      moitie: await harnais.creteDuRendu("mixes/sinus-3-lanes/", 50),
      muet: await harnais.creteDuRendu("mixes/sinus-3-lanes/", 0),
    };
  });

  expect(cretes.plein).toBeGreaterThan(0.01);
  expect(cretes.moitie).toBeCloseTo(cretes.plein / 2, 6);
  expect(cretes.muet).toBe(0);
});

test("les réglages survivent à un rechargement : volume et mapping du clavier (CA-2)", async ({ page }) => {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  await page.goto("/");
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  await expect(page.getByTestId("reglages")).toBeVisible();
  await expect(page.getByTestId("espace")).toContainText("utilisés");

  await page.getByTestId("volume").fill("40");
  await expect(page.getByTestId("volume-valeur")).toHaveText("40 %");
  // Green prend S : Red, en conflit, prend A.
  await page.getByTestId("touche-green").click();
  await expect(page.getByTestId("touche-green")).toContainText("Appuie sur une touche");
  await page.keyboard.press("KeyS");
  await expect(page.getByTestId("touche-green")).toHaveText(/^(S|KeyS)$/);
  await expect(page.getByTestId("touche-red")).toHaveText(/^(A|KeyA)$/);
  // Échap annule une capture, puis ferme l'écran.
  await page.getByTestId("touche-blue").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("touche-blue")).toHaveText(/^(D|KeyD)$/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Jouer" })).toBeVisible();

  await page.reload();
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  await expect(page.getByTestId("volume-valeur")).toHaveText("40 %");
  await expect(page.getByTestId("volume")).toHaveValue("40");
  await expect(page.getByTestId("touche-green")).toHaveText(/^(S|KeyS)$/);
  await expect(page.getByTestId("touche-red")).toHaveText(/^(A|KeyA)$/);

  await page.getByRole("button", { name: "Par défaut" }).click();
  await expect(page.getByTestId("touche-green")).toHaveText(/^(A|KeyA)$/);
  await page.reload();
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  await expect(page.getByTestId("touche-green")).toHaveText(/^(A|KeyA)$/);
  expect(erreurs).toEqual([]);
});

test("la section Version affiche la version du jeu, et son mot du menu y mène", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  const mot = page.getByRole("button", { name: "Version", exact: true });
  await mot.click();
  await expect(page.getByTestId("version")).toBeInViewport();
  await expect(page.getByTestId("version")).toHaveText(/^(v\d|[0-9a-f]{7}|dev)/);
  await expect(mot).toHaveClass(/courante/);
});

test("la section Platines choisit l'Input Device actif, et le choix survit à un rechargement (PRD M15, ticket 0)", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  const choix = page.getByTestId("input-device");
  await expect(choix).toHaveValue("");
  await expect(page.getByTestId("input-device-actif")).toContainText("Actif : Clavier");

  await choix.selectOption("clavier");
  await expect(choix).toHaveValue("clavier");
  await page.reload();
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  await expect(page.getByTestId("input-device")).toHaveValue("clavier");
});
