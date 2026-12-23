// La Difficulté retenue : la dernière choisie par le joueur, partagée entre la Bibliothèque et les
// Playlists, et celle qu'on propose quand un Mix ne l'a pas.

import { describe, expect, it } from "vitest";
import { DIFFICULTE_PAR_DEFAUT, difficulteLue, difficulteProposee, memoireLocale } from "../../src/jeu/difficulte";
import { EcranBibliotheque } from "../../src/jeu/ecran-bibliotheque";
import { EcranPlaylists } from "../../src/jeu/ecran-playlists";

const [EASY, MEDIUM, HARD, EXPERT] = [2, 3, 4, 5];

describe("difficulteProposee", () => {
  it("propose la Difficulté retenue si elle existe", () => {
    expect(difficulteProposee([1, 2, 3, 4, 5], HARD)).toBe(HARD);
  });

  it("sinon la plus proche en dessous, puis la plus proche au-dessus", () => {
    expect(difficulteProposee([1, 2, 5], HARD)).toBe(EASY);
    expect(difficulteProposee([4, 5], MEDIUM)).toBe(HARD);
    expect(difficulteProposee([], MEDIUM)).toBeNull();
  });
});

describe("difficulteLue", () => {
  it("relit un code de 1 à 5, Medium sinon", () => {
    expect(DIFFICULTE_PAR_DEFAUT).toBe(MEDIUM);
    expect([1, 5].map(difficulteLue)).toEqual([1, 5]);
    for (const brut of [undefined, null, 0, 6, 2.5, "expert"]) {
      expect(difficulteLue(brut)).toBe(MEDIUM);
    }
  });
});

describe("la Difficulté retenue par les écrans", () => {
  const charts = (empreinte: string, difficultes: string[]) => difficultes.map((difficulte) => ({ difficulte, empreinteChart: `${empreinte}-${difficulte}` }));
  const mixes = [
    { empreinte: "a", titre: "A", artiste: "X", importeLe: 1, charts: charts("a", ["beginner", "easy", "medium", "hard", "expert"]) },
    { empreinte: "b", titre: "B", artiste: "X", importeLe: 1, charts: charts("b", ["easy", "expert"]) },
  ];

  function ecrans() {
    const memoire = memoireLocale();
    const bibliotheque = new EcranBibliotheque({ memoire });
    bibliotheque.charger(mixes, []);
    const playlists = new EcranPlaylists(memoire);
    playlists.charger([{ id: "p", nom: "P", mix: ["a"], creeeLe: 0, modifieeLe: 0 }], [], bibliotheque.disponibles());
    playlists.choisir("p");
    return { memoire, bibliotheque, playlists };
  }

  it("commence à Medium, puis garde le choix d'un Mix à l'autre", () => {
    const { bibliotheque: e } = ecrans();
    e.choisir("a");
    expect(e.vue().difficulte).toBe(MEDIUM);
    e.choisirDifficulte(HARD);
    e.choisir("b");
    // Le Mix n'a pas Hard : Easy est proposée, mais Hard reste retenue.
    expect(e.vue().difficulte).toBe(EASY);
    e.choisir("a");
    expect(e.vue().difficulte).toBe(HARD);
  });

  it("est la même dans la Bibliothèque et les Playlists", () => {
    const { memoire, bibliotheque, playlists } = ecrans();
    bibliotheque.choisir("a");
    bibliotheque.choisirDifficulte(EXPERT);
    expect(playlists.vue().difficulte).toBe(EXPERT);
    playlists.choisirDifficulte(EASY);
    expect(bibliotheque.vue().difficulte).toBe(EASY);
    expect(memoire.difficulte).toBe(EASY);
  });
});
