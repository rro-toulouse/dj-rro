// Réglages persistants (PRD M16, ticket 4) : le volume général règle l'amplitude de la sortie, par
// un GainNode après l'AudioWorklet ; les réglages survivent à un rechargement (partie de CA-2). Que
// le volume s'entende reste manuel (CA-10).

import { expect, test } from "@playwright/test";
import { attendreReglage } from "./reglage-garde";
import { ligneAppareil, ouvrirFiche } from "./commandes";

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

  await page.getByTestId("volume").fill("40");
  await expect(page.getByTestId("volume-valeur")).toHaveText("40 %");
  await ouvrirFiche(page, "clavier");
  // Green prend S : Red, en conflit, prend A.
  await page.getByTestId("touche-green").click();
  await expect(page.getByTestId("touche-green")).toContainText("Appuie sur une touche");
  await page.keyboard.press("KeyS");
  await expect(page.getByTestId("touche-green")).toHaveText(/^(S|KeyS)$/);
  await expect(page.getByTestId("touche-red")).toHaveText(/^(A|KeyA)$/);
  // Échap annule une capture, revient au mot du menu, puis ferme l'écran.
  await page.getByTestId("touche-blue").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("touche-blue")).toHaveText(/^(D|KeyD)$/);
  await page.keyboard.press("Escape");
  await expect(ligneAppareil(page, "clavier")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Commandes", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Jouer" })).toBeVisible();

  await page.reload();
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  await expect(page.getByTestId("volume-valeur")).toHaveText("40 %");
  await expect(page.getByTestId("volume")).toHaveValue("40");
  await ouvrirFiche(page, "clavier");
  await expect(page.getByTestId("touche-green")).toHaveText(/^(S|KeyS)$/);
  await expect(page.getByTestId("touche-red")).toHaveText(/^(A|KeyA)$/);

  await page.getByRole("button", { name: "Par défaut" }).click();
  await expect(page.getByTestId("touche-green")).toHaveText(/^(A|KeyA)$/);
  await attendreReglage(page, "clavier", expect.objectContaining({ green: "KeyA", red: "KeyS" }));
  await page.reload();
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  await ouvrirFiche(page, "clavier");
  await expect(page.getByTestId("touche-green")).toHaveText(/^(A|KeyA)$/);
  expect(erreurs).toEqual([]);
});

test("cinq mots, une section à la fois, et la version du jeu en pied d'écran", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  await expect(page.getByTestId("sections").getByRole("button")).toHaveText(["Son", "Image", "Commandes", "Langue", "Sauvegarde"]);
  await expect(page.getByTestId("version")).toBeInViewport();
  await expect(page.getByTestId("version")).toHaveText(/^(v\d|[0-9a-f]{7}|dev)/);

  await expect(page.getByTestId("volume")).toBeVisible();
  await expect(page.getByTestId("reglages-offsets")).toBeVisible();
  await expect(page.getByTestId("appareils")).toHaveCount(0);

  await page.getByRole("button", { name: "Commandes", exact: true }).click();
  await expect(page.getByTestId("appareils").getByRole("button")).toHaveText([/^Clavier/, /^Platine Xbox 360/, /^Platine Wii/, /^Platine PS3/]);
  await expect(page.getByTestId("volume")).toHaveCount(0);
  await expect(page.getByTestId("touche-green")).toHaveCount(0);
  // Le clavier a ses touches, et ne se calibre pas.
  await ligneAppareil(page, "clavier").click();
  await expect(page.getByTestId("touche-green")).toBeVisible();
  await expect(page.getByTestId("calibration-gardee")).toHaveCount(0);

  await page.getByRole("button", { name: "Sauvegarde", exact: true }).click();
  await expect(page.getByTestId("espace")).toContainText("utilisés");
  await expect(page.getByRole("button", { name: "Exporter la sauvegarde" })).toBeVisible();
});

test("les mots se parcourent sans appui ; Valider entre dans la section, Retour revient au mot puis ferme l'écran", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  const mot = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(mot("Son")).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(mot("Image")).toBeFocused();
  await expect(page.getByTestId("nettete")).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("volume")).toBeFocused();
  // Dans la section, défiler reste dans la section.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("link", { name: "Calibrer la latence" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(mot("Son")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("reglages")).toHaveCount(0);

  // Le Retour affiché ferme l'écran, même depuis une section.
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByTestId("volume").focus();
  await page.getByRole("button", { name: "Retour" }).click();
  await expect(page.getByTestId("reglages")).toHaveCount(0);
});

test("sans stockage, la Sauvegarde reste dans le menu et garde l'alerte, sans export ni import", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "indexedDB", { value: undefined }));
  await page.goto("/");
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByRole("button", { name: "Sauvegarde", exact: true }).click();
  await expect(page.getByTestId("persistance")).toContainText("indisponible");
  await expect(page.getByRole("button", { name: "Exporter la sauvegarde" })).toHaveCount(0);
});

test("« Toujours utiliser cet appareil » choisit l'Input Device, survit à un rechargement, et se décoche (ADR 0021)", async ({
  page,
}) => {
  const ouvrir = async () => {
    await page.getByTestId("ecran-titre").click();
    await page.getByRole("button", { name: "Réglages" }).click();
    await page.getByRole("button", { name: "Commandes", exact: true }).click();
  };
  await page.goto("/");
  await ouvrir();
  const choix = page.getByTestId("choix-appareil");
  const toujours = page.getByTestId("toujours");
  await expect(choix).toContainText("Automatique");
  await expect(ligneAppareil(page, "clavier")).toHaveText(/Actif$/);
  await expect(ligneAppareil(page, "xbox")).toHaveText(/À connecter$/);

  await ligneAppareil(page, "clavier").click();
  await expect(toujours).not.toBeChecked();
  await toujours.check();
  await attendreReglage(page, "inputDevice", "clavier");
  await page.reload();
  await ouvrir();
  await expect(choix).toHaveText("Choisi : Clavier. S'il est absent, le choix redevient automatique.");
  await ligneAppareil(page, "clavier").click();
  await expect(toujours).toBeChecked();
  await toujours.uncheck();
  await attendreReglage(page, "inputDevice", null);
  await page.getByRole("button", { name: "Retour" }).click();
  await expect(choix).toContainText("Automatique");
});

test("Valider ouvre une fiche ; Retour revient à la liste, puis au mot, puis ferme l'écran (ADR 0021)", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  const mot = page.getByRole("button", { name: "Commandes", exact: true });
  await expect(page.getByRole("button", { name: "Son", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(mot).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(ligneAppareil(page, "clavier")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(ligneAppareil(page, "xbox")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("toujours")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(ligneAppareil(page, "clavier")).toBeFocused();
  // Une fiche sans rien à régler garde le Retour vers la liste.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("fiche-appareil")).toContainText("Platine Xbox 360");
  await page.keyboard.press("Escape");
  await expect(ligneAppareil(page, "xbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(mot).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("reglages")).toHaveCount(0);
});

test("sans WebHID, les platines Wii et PS3 restent listées et disent quel navigateur il faut (ADR 0021)", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "hid", { value: undefined }));
  await page.goto("/");
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByRole("button", { name: "Commandes", exact: true }).click();
  await expect(ligneAppareil(page, "wii")).toHaveText(/Indisponible$/);
  await ligneAppareil(page, "ps3").click();
  await expect(page.getByTestId("conseil-appareil")).toContainText("Chrome ou Edge");
});
