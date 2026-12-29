// La section « Commandes » des Réglages (ADR 0021) : la liste des Input Devices, puis la fiche de l'un.

import { expect, type Page } from "@playwright/test";

export type Cle = "clavier" | "xbox" | "wii" | "ps3";

/** La ligne de l'appareil dans la liste. */
export const ligneAppareil = (page: Page, cle: Cle) => page.getByTestId(`appareil-${cle}`);

/** Depuis les Réglages, ouvre « Commandes », sur la liste, puis la fiche `cle`. */
export async function ouvrirFiche(page: Page, cle: Cle): Promise<void> {
  await page.getByRole("button", { name: "Commandes", exact: true }).click();
  await ligneAppareil(page, cle).click();
  await expect(page.getByTestId("fiche-appareil")).toBeVisible();
}
