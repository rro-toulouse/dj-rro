// La langue de l'interface suit le réglage `langue` du joueur (PRD M18) : dès le démarrage de la page,
// à chaque changement des Réglages (à chaud, sans rechargement) et, pour « auto », à chaque
// changement de langue du navigateur (`languagechange`).

import { langue, utiliserLangue } from "./i18n.svelte";
import { langueResolue, type ReglageLangue } from "./langues";

/** Ce que la langue demande aux réglages du joueur : `ReglagesJoueur` en a la forme. */
export interface ReglagesDeLangue {
  readonly langue: ReglageLangue;
  abonner(abonne: () => void): () => void;
}

/** Ce que la langue demande au navigateur : `navigator` et `window`. */
export interface Navigateur {
  readonly languages: readonly string[];
}

/** Applique la langue de `reglages` et la suit ; la promesse tient quand la première est chargée.
 * Renvoie de quoi arrêter de suivre. */
export async function suivreLangueDuJoueur(
  reglages: ReglagesDeLangue,
  navigateur: Navigateur | undefined = globalThis.navigator,
  fenetre: Pick<EventTarget, "addEventListener" | "removeEventListener"> | undefined = globalThis.window,
): Promise<() => void> {
  const voulue = () => langueResolue(reglages.langue, navigateur?.languages ?? []);
  const suivre = () => {
    if (voulue() !== langue()) {
      utiliserLangue(voulue()).catch((e: unknown) => console.warn("langue non chargée", e));
    }
  };
  await utiliserLangue(voulue());
  const desabonner = reglages.abonner(suivre);
  fenetre?.addEventListener("languagechange", suivre);
  return () => {
    desabonner();
    fenetre?.removeEventListener("languagechange", suivre);
  };
}
