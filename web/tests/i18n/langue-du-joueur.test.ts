// La langue de l'interface suit le réglage du joueur (PRD M18) : au démarrage, à chaque changement
// (à chaud), et pour « auto », à chaque changement de langue du navigateur.

import { afterEach, describe, expect, it } from "vitest";
import { langue, utiliserLangue } from "../../src/i18n/i18n.svelte";
import type { ReglageLangue } from "../../src/i18n/langues";
import { suivreLangueDuJoueur } from "../../src/i18n/langue-du-joueur";

class FauxReglages {
  private readonly abonnes = new Set<() => void>();
  constructor(public langue: ReglageLangue) {}
  abonner(abonne: () => void): () => void {
    this.abonnes.add(abonne);
    return () => void this.abonnes.delete(abonne);
  }
  changer(langue: ReglageLangue): void {
    this.langue = langue;
    this.abonnes.forEach((a) => a());
  }
}

class FauxNavigateur extends EventTarget {
  constructor(public languages: string[]) {
    super();
  }
}

/** Laisse finir les chargements de catalogues en cours. */
const chargements = () => new Promise((fini) => setTimeout(fini, 20));

describe("suivreLangueDuJoueur", () => {
  let arreter = () => {};
  afterEach(async () => {
    arreter();
    await utiliserLangue("en");
  });

  it("applique le réglage dès le démarrage, puis à chaque changement", async () => {
    const reglages = new FauxReglages("fr");
    const navigateur = new FauxNavigateur(["en-US"]);
    arreter = await suivreLangueDuJoueur(reglages, navigateur, navigateur);
    expect(langue()).toBe("fr");

    reglages.changer("en");
    await chargements();
    expect(langue()).toBe("en");
  });

  it("« auto » suit le navigateur, et ses changements", async () => {
    const reglages = new FauxReglages("auto");
    const navigateur = new FauxNavigateur(["fr-FR"]);
    arreter = await suivreLangueDuJoueur(reglages, navigateur, navigateur);
    expect(langue()).toBe("fr");

    navigateur.languages = ["de-DE"];
    navigateur.dispatchEvent(new Event("languagechange"));
    await chargements();
    expect(langue()).toBe("en");
  });

  it("ne suit plus rien une fois arrêté", async () => {
    const reglages = new FauxReglages("en");
    const navigateur = new FauxNavigateur([]);
    (await suivreLangueDuJoueur(reglages, navigateur, navigateur))();
    reglages.changer("fr");
    await chargements();
    expect(langue()).toBe("en");
  });
});
