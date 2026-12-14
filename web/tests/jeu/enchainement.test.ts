// L'enchaînement des Parties d'une Playlist (PRD M17, ticket 7) : la Partie en cours, le cumul des
// scores des Parties finies, et le Passage de Playlist, seulement quand toutes sont finies.

import { describe, expect, it } from "vitest";
import { EnchainementPlaylist } from "../../src/jeu/enchainement";
import type { LancementPlaylist } from "../../src/jeu/ecran-playlists";

const partie = (empreinte: string) => ({ empreinte, titre: empreinte, difficulte: 5, empreinteChart: `${empreinte}-expert` });

const LANCEMENT: LancementPlaylist = {
  playlist: "l1",
  nom: "Soirée",
  difficulte: 5,
  nomDifficulte: "expert",
  parties: [partie("a"), partie("b"), partie("a")],
  aTelecharger: [],
};

describe("EnchainementPlaylist", () => {
  it("commence par la première Partie, sans cumul", () => {
    const e = new EnchainementPlaylist(LANCEMENT);
    expect(e.partie).toEqual(partie("a"));
    expect(e.vue()).toEqual({ nom: "Soirée", rang: "1 / 3", score: null, cumul: 0, suivant: false, termine: false });
  });

  it("cumule les scores des Parties finies et passe à la suivante", () => {
    const e = new EnchainementPlaylist(LANCEMENT);
    e.finie("p1", 100);
    expect(e.vue()).toEqual({ nom: "Soirée", rang: "1 / 3", score: 100, cumul: 100, suivant: true, termine: false });
    expect(e.suivante()).toEqual(partie("b"));
    expect(e.vue()).toMatchObject({ rang: "2 / 3", score: null, cumul: 100, suivant: false });
    e.finie("p2", 0);
    e.suivante();
    e.finie("p3", 250);
    expect(e.vue()).toEqual({ nom: "Soirée", rang: "3 / 3", score: 250, cumul: 350, suivant: false, termine: true });
    expect(e.suivante()).toBeNull();
  });

  it("ne passe pas à la suivante avant la fin de la Partie en cours", () => {
    const e = new EnchainementPlaylist(LANCEMENT);
    expect(e.suivante()).toBeNull();
    expect(e.partie).toEqual(partie("a"));
  });

  it("ne compte qu'une fois une Partie finie", () => {
    const e = new EnchainementPlaylist(LANCEMENT);
    e.finie("p1", 100);
    e.finie("p1bis", 100);
    expect(e.vue().cumul).toBe(100);
  });

  it("donne le Passage de Playlist seulement quand toutes les Parties sont finies", () => {
    const e = new EnchainementPlaylist(LANCEMENT);
    e.finie("p1", 100);
    expect(e.passage("q", 9)).toBeNull();
    e.suivante();
    e.finie("p2", 20);
    e.suivante();
    e.finie("p3", 3);
    expect(e.passage("q", 9)).toEqual({ id: "q", playlist: "l1", difficulte: "expert", parties: ["p1", "p2", "p3"], total: 123, finiLe: 9 });
  });
});
