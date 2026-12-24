// L'enchaînement des Parties d'une Playlist (PRD M17, ticket 7) : la Partie en cours, le cumul des
// scores des Parties finies, la Partie à préparer d'avance, le récapitulatif page par page,
// et le Passage de Playlist, seulement quand toutes sont finies.

import { describe, expect, it } from "vitest";
import { EnchainementPlaylist, type PartieFinie } from "../../src/jeu/enchainement";
import type { LancementPlaylist } from "../../src/jeu/ecran-playlists";

const partie = (empreinte: string) => ({ empreinte, titre: empreinte.toUpperCase(), artiste: `artiste ${empreinte}`, difficulte: 5, empreinteChart: `${empreinte}-expert` });

const LANCEMENT: LancementPlaylist = {
  playlist: "l1",
  nom: "Soirée",
  difficulte: 5,
  nomDifficulte: "expert",
  parties: [partie("a"), partie("b"), partie("a")],
  aTelecharger: [],
};

const finie = (id: string, score: number, courbe: number[] = [0, score]): PartieFinie => ({
  partie: id,
  bilan: { score, meilleurStreak: score / 10, jugements: [] },
  courbe,
});

function toutesFinies(): EnchainementPlaylist {
  const e = new EnchainementPlaylist(LANCEMENT);
  e.finie(finie("p1", 100));
  e.suivante();
  e.finie(finie("p2", 20));
  e.suivante();
  e.finie(finie("p3", 3));
  return e;
}

describe("EnchainementPlaylist", () => {
  it("commence par la première Partie, sans cumul", () => {
    const e = new EnchainementPlaylist(LANCEMENT);
    expect(e.partie).toEqual(partie("a"));
    expect(e.vue()).toEqual({ nom: "Soirée", cumul: 0, recapitulatif: null });
  });

  it("passe à la suivante, avec le cumul", () => {
    const e = new EnchainementPlaylist(LANCEMENT);
    e.finie(finie("p1", 100));
    expect(e.suivante()).toEqual(partie("b"));
    expect(e.vue()).toEqual({ nom: "Soirée", cumul: 100, recapitulatif: null });
    e.finie(finie("p2", 0));
    e.suivante();
    expect(e.vue()).toMatchObject({ cumul: 100 });
    e.finie(finie("p3", 250));
    expect(e.suivante()).toBeNull();
    expect(e.vue().cumul).toBe(350);
  });

  it("ne passe pas à la suivante avant la fin de la Partie en cours", () => {
    const e = new EnchainementPlaylist(LANCEMENT);
    expect(e.suivante()).toBeNull();
    expect(e.partie).toEqual(partie("a"));
  });

  it("donne d'avance la Partie à préparer, sans y passer", () => {
    const e = new EnchainementPlaylist(LANCEMENT);
    expect(e.prochaine).toEqual(partie("b"));
    expect(e.partie).toEqual(partie("a"));
    expect(toutesFinies().prochaine).toBeNull();
  });

  it("ne compte qu'une fois une Partie finie", () => {
    const e = new EnchainementPlaylist(LANCEMENT);
    e.finie(finie("p1", 100));
    e.finie(finie("p1bis", 100));
    expect(e.vue().cumul).toBe(100);
  });

  it("donne le Passage de Playlist seulement quand toutes les Parties sont finies", () => {
    const e = new EnchainementPlaylist(LANCEMENT);
    e.finie(finie("p1", 100));
    expect(e.passage("q", 9)).toBeNull();
    expect(toutesFinies().passage("q", 9)).toEqual({ id: "q", playlist: "l1", difficulte: "expert", parties: ["p1", "p2", "p3"], total: 123, finiLe: 9 });
  });

  it("récapitule d'abord le total et le score de chaque Mix", () => {
    expect(toutesFinies().vue().recapitulatif).toEqual({
      page: 0,
      pages: 4,
      mixes: [
        { titre: "A", score: 100 },
        { titre: "B", score: 20 },
        { titre: "A", score: 3 },
      ],
      detail: null,
    });
  });

  it("montre ensuite une page par Mix, sans dépasser la première ni la dernière", () => {
    const e = toutesFinies();
    e.tournerPage(-1);
    expect(e.vue().recapitulatif?.page).toBe(0);
    e.tournerPage(1);
    e.tournerPage(1);
    expect(e.vue().recapitulatif).toMatchObject({ page: 2, detail: { rang: "2 / 3", titre: "B", bilan: { score: 20, meilleurStreak: 2 } } });
    for (let i = 0; i < 5; i++) e.tournerPage(1);
    expect(e.vue().recapitulatif?.page).toBe(3);
  });

  it("dessine la montée du total, puis celle de chaque Mix, sans refaire la courbe à chaque frame", () => {
    const e = toutesFinies();
    expect(e.courbe).toBe(e.courbe);
    expect(e.courbe[0]).toBe(0);
    expect(e.courbe.at(-1)).toBe(123);
    expect([...e.courbe]).toEqual([...e.courbe].sort((a, b) => a - b));
    e.tournerPage(1);
    expect(e.courbe).toEqual([0, 100]);
  });

  it("garde une courbe du total bornée pour une longue Playlist", () => {
    const parties = Array.from({ length: 300 }, () => partie("a"));
    const e = new EnchainementPlaylist({ ...LANCEMENT, parties });
    for (let i = 0; i < parties.length; i++) {
      e.finie(finie(`p${i}`, 511, Array.from({ length: 512 }, (_, s) => s)));
      e.suivante();
    }
    expect(e.courbe.length).toBeLessThan(2_000);
    expect(e.courbe.at(-1)).toBe(300 * 511);
  });
});
