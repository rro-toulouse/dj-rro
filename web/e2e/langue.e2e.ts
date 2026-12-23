// CA-3 du PRD M18 : l'interface change de langue à chaud depuis les Réglages, le choix survit à un
// rechargement, et « Auto » suit la langue du navigateur. Le test lit le sélecteur de langue, avec
// `<html lang>`. Le bouton des Réglages de la Bibliothèque est traduit (ticket 3) : « Settings » ou
// « Réglages » selon la langue.

import { expect, type Page, test } from "@playwright/test";
import { attendreReglage } from "./reglage-garde";

async function ouvrirReglages(page: Page): Promise<void> {
  // Hors du mode test, le jeu s'ouvre sur l'écran titre.
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: /^(Settings|Réglages)$/ }).click();
  await expect(page.getByTestId("reglages")).toBeVisible();
  await page.getByRole("button", { name: /^(Langue|Language)$/ }).click();
}

const titre = (page: Page) => page.getByRole("button", { name: /^(Langue|Language)$/ });

test.describe("navigateur en anglais", () => {
  test.use({ locale: "en-US" });

  test("change de langue à chaud, et garde le choix après un rechargement", async ({ page }) => {
    const erreurs: string[] = [];
    page.on("pageerror", (e) => erreurs.push(e.message));
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await ouvrirReglages(page);
    await expect(titre(page)).toHaveText("Language");
    await expect(page.getByTestId("langue")).toHaveValue("auto");
    await expect(page.getByTestId("langue").locator("option[value=auto]")).toHaveText("Automatic (English)");

    await page.getByTestId("langue").selectOption("fr");
    await expect(titre(page)).toHaveText("Langue");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(page.getByTestId("langue").locator("option[value=auto]")).toHaveText("Automatique (English)");

    await attendreReglage(page, "langue", "fr");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await ouvrirReglages(page);
    await expect(page.getByTestId("langue")).toHaveValue("fr");
    await expect(titre(page)).toHaveText("Langue");

    await page.getByTestId("langue").selectOption("auto");
    await expect(titre(page)).toHaveText("Language");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(erreurs).toEqual([]);
  });
});

test.describe("« Auto » suit le navigateur", () => {
  test.describe("en français", () => {
    test.use({ locale: "fr-FR" });
    test("l'interface est en français", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("lang", "fr");
      await ouvrirReglages(page);
      await expect(titre(page)).toHaveText("Langue");
    });
  });

  test.describe("dans une langue sans catalogue", () => {
    test.use({ locale: "de-DE" });
    test("l'interface est en anglais", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await ouvrirReglages(page);
      await expect(titre(page)).toHaveText("Language");
    });
  });

  test("la page de calibration suit aussi la langue", async ({ browser }) => {
    const contexte = await browser.newContext({ locale: "fr-CA" });
    const page = await contexte.newPage();
    await page.goto("/calibration.html");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await contexte.close();
  });
});
