// Calibration de la latence dans le navigateur (PRD M14, ticket 5). Le calcul et le déroulé sont
// vérifiés par Vitest ; ici, la page de calibration se pilote au clavier dans Chrome, et les offsets
// des réglages arrivent au moteur par la commande SetOffsets. Que le clic et le flash
// tombent juste ne se vérifie qu'à l'oreille et à l'œil (manuel, ticket 6).

import { expect, test } from "@playwright/test";

test("la page de calibration se pilote au clavier et revient aux Réglages", async ({ page }) => {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  await page.goto("/calibration.html");
  const consigne = page.getByTestId("consigne");
  const compteur = page.getByTestId("compteur");

  await expect(consigne).toHaveText(/Appuie sur Entrée pour commencer/);
  await page.keyboard.press("Enter");
  await expect(consigne).toHaveText("Étape 1/2 : tape la barre d'espace sur chaque clic.");
  await expect(compteur).toHaveText("Taps : 0 / 16");
  await expect(page.getByTestId("resultat")).toHaveText("Audio : 0,0 ms · Vidéo : 0,0 ms");

  await page.keyboard.press("Space");
  await page.keyboard.press("Space");
  await expect(compteur).toHaveText("Taps : 2 / 16");
  await page.keyboard.press("r");
  await expect(compteur).toHaveText("Taps : 0 / 16");

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("reglages")).toBeVisible();
  expect(erreurs).toEqual([]);
});

test("Retour de la calibration rouvre les Réglages sur Son, sans écran titre ; de là, Retour mène à la Bibliothèque", async ({
  page,
}) => {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  await page.goto("/");
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByRole("link", { name: "Calibrer la latence" }).click();
  await expect(page.getByTestId("consigne")).toBeVisible();

  await page.getByRole("button", { name: "Retour (Échap)" }).click();
  await expect(page.getByRole("button", { name: "Son", exact: true })).toBeFocused();
  await expect(page.getByTestId("reglages-offsets")).toBeVisible();
  await expect(page.getByTestId("ecran-titre")).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("reglages")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Jouer" })).toBeVisible();

  // L'adresse est celle du jeu : recharger la page repasse par l'écran titre.
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await expect(page.getByTestId("ecran-titre")).toBeVisible();
  expect(erreurs).toEqual([]);
});

test.describe("navigateur en anglais (PRD M18)", () => {
  test.use({ locale: "en-US" });

  test("la page de calibration suit le réglage langue du joueur, comme le jeu", async ({ page }) => {
    const erreurs: string[] = [];
    page.on("pageerror", (e) => erreurs.push(e.message));
    await page.goto("/calibration.html");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Latency calibration");
    await expect(page.getByTestId("consigne")).toHaveText(/Press Enter to start/);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("consigne")).toHaveText("Step 1/2: tap the space bar on each click.");
    await expect(page.getByTestId("compteur")).toHaveText("Taps: 0 / 16");
    await expect(page.getByTestId("resultat")).toHaveText("Audio: 0.0 ms · Video: 0.0 ms");
    await expect(page.getByRole("button", { name: "Back (Escape)" })).toBeVisible();

    // Le français choisi dans les Réglages du jeu l'emporte sur la langue du navigateur.
    await page.goto("/");
    await page.getByTestId("ecran-titre").click();
    await page.getByRole("button", { name: /^(Settings|Réglages)$/ }).click();
    await page.getByRole("button", { name: /^(Langue|Language)$/ }).click();
    await page.getByTestId("langue").selectOption("fr");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await page.goto("/calibration.html");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Calibration de la latence");
    await expect(page.getByTestId("consigne")).toHaveText(/Appuie sur Entrée pour commencer/);
    expect(erreurs).toEqual([]);
  });
});

test("les offsets des réglages partent au moteur au chargement du Mix, puis en cours de Mix", async ({ page }) => {
  await page.goto("/banc.html");

  const lus = await page.evaluate(async () => {
    const chemin = "/e2e/offsets.ts";
    const harnais = (await import(/* @vite-ignore */ chemin)) as typeof import("./offsets");
    return harnais.offsetsDuMoteur(
      "mixes/sinus-3-lanes/",
      { audioUs: 30_000, videoUs: -12_000 },
      { audioUs: 7_800, videoUs: -79_900 },
    );
  });

  // En frames à 48 kHz : 30 ms = 1 440, −12 ms = −576, 7,8 ms = 374, −79,9 ms = −3 835.
  expect(lus).toEqual({
    auChargement: { audio: 1_440, video: -576 },
    apresReglage: { audio: 374, video: -3_835 },
  });
});
