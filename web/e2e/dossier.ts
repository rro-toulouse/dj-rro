import type { Page } from "@playwright/test";

/** Choisit le dossier d'un Mix, puis l'ajoute avec le titre et l'artiste proposés. */
export async function importerDossier(page: Page, dossier: string): Promise<void> {
  await page.getByTestId("dossier-mix").setInputFiles(dossier);
  await page.getByTestId("mix-json").getByRole("button", { name: /^(Ajouter à la Bibliothèque|Add to the Library)$/ }).click();
}
