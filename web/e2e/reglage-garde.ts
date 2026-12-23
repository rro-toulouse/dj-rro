// Attend qu'un réglage du joueur soit écrit dans IndexedDB. L'écran change dès le clic et l'écriture
// suit : recharger la page tout de suite la couperait.

import { expect, type Page } from "@playwright/test";

/** Attend que le magasin garde `valeur` (une valeur, ou un comparateur d'`expect`) pour le réglage `nom`. */
export async function attendreReglage(page: Page, nom: string, valeur: unknown): Promise<void> {
  const garde = () =>
    page.evaluate(async (nom) => {
      const charger = (chemin: string) => import(/* @vite-ignore */ chemin);
      const { Stockage } = (await charger("/src/sauvegarde/stockage.ts")) as typeof import("../src/sauvegarde/stockage");
      const stockage = await Stockage.ouvrir();
      const lue = await stockage.reglage<unknown>(nom, null);
      stockage.fermer();
      return lue;
    }, nom);
  await expect.poll(garde).toEqual(valeur);
}
