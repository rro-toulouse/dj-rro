// Page de calibration de la latence (PRD M14, ticket 5), `calibration.html`. Les offsets mesurés
// sont gardés dans les réglages du joueur (PRD M16, ticket 4) : le jeu les envoie au moteur à chaque
// Mix chargé (commande SetOffsets). Échap revient aux Réglages du jeu.

import { mount } from "svelte";
import Calibration from "./Calibration.svelte";
import type { OffsetsUs } from "./offsets";
import { suivreLangueDuJoueur } from "../i18n/langue-du-joueur";
import { ouvrirReglages } from "../reglages/reglages";

const cible = document.getElementById("app");
if (cible === null) {
  throw new Error("calibration.html: #app element is missing");
}

void ouvrirReglages().then(async (reglages) => {
  // La langue du joueur (PRD M18) : ses catalogues sont chargés avant le premier affichage.
  await suivreLangueDuJoueur(reglages);
  mount(Calibration, {
    target: cible,
    props: {
      initial: reglages.offsets,
      appliquer: (offsets: OffsetsUs) => {
        reglages.changerOffsets(offsets).catch((e: unknown) => console.warn("offsets non gardés", e));
      },
      retour: () => location.assign(`${import.meta.env.BASE_URL}?reglages`),
    },
  });
});
