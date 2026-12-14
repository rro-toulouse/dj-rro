// L'écran guidé de la calibration des platines (PRD M15, ticket 4, #325) : il enchaîne les étapes
// que déclare la capacité `calibration` de l'Input Device actif, refait une étape dont la mesure ne
// suffit pas, et garde la calibration produite dans les Réglages.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { message, type Message } from "../../src/i18n/message";
import { EcranCalibration } from "../../src/jeu/ecran-calibration";
import type { Calibrable, MesureCalibration } from "../../src/jeu/input-devices";
import { ecrite } from "../i18n/ecrit";

/** Une calibration factice : chaque étape garde le nombre qu'on lui a « mesuré ». */
function calibrable(erreurs: Record<string, Message> = {}) {
  const journal: string[] = [];
  let enCours = "";
  const mesure: MesureCalibration<Record<string, number>> & { valeurs: Record<string, number> } = {
    valeurs: {},
    commencer(id) {
      enCours = id;
      journal.push(`commencer ${id}`);
    },
    apercu: () => message("platines.apercu.repos", { ecart: enCours }),
    finir() {
      journal.push(`finir ${enCours}`);
      const erreur = erreurs[enCours];
      if (erreur) {
        delete erreurs[enCours];
        return erreur;
      }
      mesure.valeurs[enCours] = journal.length;
      return null;
    },
    resultat: () => ({ ...mesure.valeurs }),
    arreter: () => void journal.push("arreter"),
  };
  const c: Calibrable<Record<string, number>> = {
    etapes: [
      { id: "repos", titre: message("platines.repos.titre"), consigne: message("platines.repos.consigne") },
      { id: "tours", titre: message("platines.tours.titre", { n: 5 }), consigne: message("platines.tours.consigne", { n: 5 }) },
    ],
    mesurer: () => (journal.push("mesurer"), mesure),
    decrire: (r) => message("platines.apercu.crossfader", { min: r.repos, max: r.tours }),
  };
  return { c, journal };
}

function ecran(erreurs: Record<string, Message> = {}) {
  const { c, journal } = calibrable(erreurs);
  const gardees: unknown[] = [];
  const e = new EcranCalibration(message("platines.wii"), c, async (r) => void gardees.push(r));
  return { e, journal, gardees };
}

/** La vue de `e`, en français. */
const vue = (e: { vue(): unknown }) => ecrite(e.vue()) as Record<string, unknown>;

describe("EcranCalibration", () => {
  beforeAll(() => utiliserLangue("fr"));
  afterAll(() => utiliserLangue("en"));

  it("montre la consigne de la première étape, sans rien mesurer avant que le joueur commence", () => {
    const { e, journal } = ecran();
    expect(vue(e)).toEqual({
      appareil: "Platine Wii",
      etape: "Étape 1 sur 2 : Repos",
      consigne: "Ne touche pas au plateau. Commence, attends deux secondes, puis valide.",
      etat: "consigne",
      apercu: null,
      erreur: null,
      resultat: null,
    });
    expect(journal).toEqual(["mesurer"]);
  });

  it("enchaîne les étapes, puis garde la calibration produite et la décrit", async () => {
    const { e, journal, gardees } = ecran();
    e.commencer();
    expect(e.vue().etat).toBe("mesure");
    expect(vue(e).apercu).toBe("Plateau au repos : ±repos");
    e.valider();
    expect(vue(e).etape).toBe("Étape 2 sur 2 : 5 tours");
    expect(e.vue().etat).toBe("consigne");
    e.commencer();
    await e.valider();
    expect(gardees).toEqual([{ repos: 3, tours: 5 }]);
    expect(vue(e)).toMatchObject({ etat: "fini", resultat: "Crossfader : de 3 à 5" });
    expect(journal).toEqual(["mesurer", "commencer repos", "finir repos", "commencer tours", "finir tours", "arreter"]);
  });

  it("fait refaire une étape dont la mesure ne suffit pas, en disant pourquoi", async () => {
    const { e, gardees } = ecran({ tours: message("platines.erreur.pasTourne", { n: 5 }) });
    e.commencer();
    e.valider();
    e.commencer();
    await e.valider();
    expect(vue(e)).toMatchObject({
      etape: "Étape 2 sur 2 : 5 tours",
      etat: "consigne",
      erreur: "Le plateau n'a pas tourné : fais 5 tours complets dans le sens horaire.",
    });
    expect(gardees).toEqual([]);
    e.commencer();
    expect(e.vue().erreur).toBeNull();
    await e.valider();
    expect(e.vue().etat).toBe("fini");
    expect(gardees).toHaveLength(1);
  });

  it("n'enregistre rien si le joueur annule, et arrête la mesure", () => {
    const { e, journal, gardees } = ecran();
    e.commencer();
    e.annuler();
    expect(journal.at(-1)).toBe("arreter");
    expect(gardees).toEqual([]);
    e.annuler();
    expect(journal.filter((l) => l === "arreter")).toHaveLength(1);
  });

  it("ignore valider avant commencer", async () => {
    const { e, journal } = ecran();
    await e.valider();
    expect(journal).toEqual(["mesurer"]);
    expect(e.vue().etat).toBe("consigne");
  });

  it("dit si la calibration n'a pas pu être gardée", async () => {
    const { c } = calibrable();
    const e = new EcranCalibration(message("platines.wii"), c, () => Promise.reject(new Error("plein")));
    e.commencer();
    e.valider();
    e.commencer();
    await e.valider();
    expect(vue(e)).toMatchObject({ etat: "fini", erreur: "Calibration non gardée : plein" });
  });

  it("s'écrit en anglais", async () => {
    const { e } = ecran();
    await utiliserLangue("en");
    const anglais = vue(e);
    await utiliserLangue("fr");
    expect(anglais).toMatchObject({
      appareil: "Wii turntable",
      etape: "Step 1 of 2: Rest",
      consigne: "Don't touch the platter. Start, wait two seconds, then confirm.",
    });
  });
});
