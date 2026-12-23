// L'écran des Playlists (PRD M17, ticket 7) : la liste des Playlists, le détail de la Playlist
// choisie (ses Mix, un Mix importé supprimé grisé, un Mix livré à télécharger), les Difficultés que
// tous ses Mix possèdent avec le meilleur total de chacune, et ce qu'il faut pour la lancer.

import { describe, expect, it } from "vitest";
import { EcranPlaylists, type MixDisponible } from "../../src/jeu/ecran-playlists";
import type { PassagePlaylist, Playlist } from "../../src/sauvegarde/stockage";

function mix(empreinte: string, titre: string, difficultes = ["easy", "expert"], options: Partial<MixDisponible> = {}): MixDisponible {
  return {
    empreinte,
    titre,
    artiste: "Artiste",
    charts: difficultes.map((difficulte) => ({ difficulte, empreinteChart: `${empreinte}-${difficulte}` })),
    livre: false,
    telecharge: true,
    ...options,
  };
}

const playlist = (id: string, nom: string, mixes: string[]): Playlist => ({ id, nom, mix: mixes, creeeLe: 1, modifieeLe: 1 });

const passage = (id: string, liste: string, difficulte: string, total: number): PassagePlaylist => ({
  id,
  playlist: liste,
  difficulte,
  parties: [],
  total,
  finiLe: 1,
});

const TAPS = mix("taps", "Judge Taps");
const EFFETS = mix("effets", "Effets", ["expert"]);

function ecran(playlists: Playlist[], mixes: MixDisponible[] = [TAPS, EFFETS], passages: PassagePlaylist[] = []): EcranPlaylists {
  const e = new EcranPlaylists();
  e.charger(playlists, passages, mixes);
  return e;
}

describe("EcranPlaylists", () => {
  it("liste les Playlists par nom, avec leur nombre de Mix, sans Playlist choisie", () => {
    const vue = ecran([playlist("b", "Nuit", ["taps"]), playlist("a", "après-midi", ["taps", "effets"])]).vue();
    expect(vue.playlists).toEqual([
      { id: "a", nom: "après-midi", nombre: 2 },
      { id: "b", nom: "Nuit", nombre: 1 },
    ]);
    expect(vue.choisie).toBeNull();
    expect(vue.lancer).toBe(false);
  });

  it("propose d'ajouter tous les Mix de la Bibliothèque, par titre", () => {
    expect(ecran([]).vue().aAjouter).toEqual([
      { empreinte: "effets", titre: "Effets" },
      { empreinte: "taps", titre: "Judge Taps" },
    ]);
  });

  it("détaille la Playlist choisie : ses Mix dans l'ordre, un même Mix deux fois", () => {
    const e = ecran([playlist("a", "Soirée", ["taps", "effets", "taps"])]);
    e.choisir("a");
    const choisie = e.vue().choisie!;
    expect(choisie.id).toBe("a");
    expect(choisie.nom).toBe("Soirée");
    expect(choisie.mix.map((m) => [m.place, m.titre, m.absent, m.aTelecharger])).toEqual([
      [0, "Judge Taps", false, false],
      [1, "Effets", false, false],
      [2, "Judge Taps", false, false],
    ]);
  });

  it("ne garde que les Difficultés de tous les Mix, la plus proche de la retenue par défaut, avec leur meilleur total", () => {
    const e = ecran(
      [playlist("a", "Soirée", ["taps", "taps"]), playlist("b", "Autre", ["taps", "effets"])],
      [TAPS, EFFETS],
      [passage("p1", "a", "expert", 300), passage("p2", "a", "expert", 500), passage("p3", "b", "easy", 900)],
    );
    e.choisir("a");
    expect(e.vue().choisie!.difficultes).toEqual([
      { code: 2, nom: "Easy", meilleurTotal: null },
      { code: 5, nom: "Expert", meilleurTotal: 500 },
    ]);
    expect(e.vue().difficulte).toBe(2);
    e.choisirDifficulte(5);
    expect(e.vue().difficulte).toBe(5);

    e.choisir("b");
    expect(e.vue().choisie!.difficultes.map((d) => d.nom)).toEqual(["Expert"]);
    expect(e.vue().difficulte).toBe(5);
    e.choisirDifficulte(2);
    expect(e.vue().difficulte).toBe(5);
  });

  it("lance la Playlist : une Partie par Mix, à la Difficulté choisie, et les Mix livrés à télécharger d'abord", () => {
    const livre = mix("livre", "Livré", ["expert"], { livre: true, telecharge: false });
    const e = ecran([playlist("a", "Soirée", ["taps", "livre", "taps", "livre"])], [TAPS, livre]);
    e.choisir("a");
    e.choisirDifficulte(5);
    expect(e.vue().choisie!.mix.map((m) => m.aTelecharger)).toEqual([false, true, false, true]);
    expect(e.vue().lancer).toBe(true);
    expect(e.lancement()).toEqual({
      playlist: "a",
      nom: "Soirée",
      difficulte: 5,
      nomDifficulte: "expert",
      parties: [
        { empreinte: "taps", titre: "Judge Taps", artiste: TAPS.artiste, difficulte: 5, empreinteChart: "taps-expert" },
        { empreinte: "livre", titre: "Livré", artiste: livre.artiste, difficulte: 5, empreinteChart: "livre-expert" },
        { empreinte: "taps", titre: "Judge Taps", artiste: TAPS.artiste, difficulte: 5, empreinteChart: "taps-expert" },
        { empreinte: "livre", titre: "Livré", artiste: livre.artiste, difficulte: 5, empreinteChart: "livre-expert" },
      ],
      aTelecharger: ["livre"],
    });
  });

  it("grise un Mix importé supprimé : la Playlist ne se lance pas tant qu'il manque", () => {
    const e = ecran([playlist("a", "Soirée", ["taps", "0123456789abcdef"])], [TAPS]);
    e.choisir("a");
    const vue = e.vue();
    expect(vue.choisie!.mix[1]).toMatchObject({ place: 1, titre: "", absent: true });
    expect(vue.choisie!.difficultes).toEqual([]);
    expect(vue.lancer).toBe(false);
    expect(e.lancement()).toBeNull();
  });

  it("ne lance pas une Playlist vide", () => {
    const e = ecran([playlist("a", "Vide", [])]);
    e.choisir("a");
    expect(e.vue().lancer).toBe(false);
    expect(e.lancement()).toBeNull();
  });

  it("garde la Playlist choisie après un rechargement, l'oublie si elle a été supprimée", () => {
    const e = ecran([playlist("a", "Soirée", ["taps"])]);
    e.choisir("a");
    e.charger([playlist("a", "Renommée", ["taps", "effets"])], [], [TAPS, EFFETS]);
    expect(e.vue().choisie?.nom).toBe("Renommée");
    expect(e.vue().difficulte).toBe(5);
    e.charger([], [], [TAPS, EFFETS]);
    expect(e.vue().choisie).toBeNull();
    expect(e.vue().difficulte).toBeNull();
  });

  it("demande confirmation avant de supprimer la Playlist", () => {
    const e = ecran([playlist("a", "Soirée", ["taps"])]);
    e.demanderSuppression("a");
    expect(e.vue().suppression).toEqual({ id: "a", nom: "Soirée" });
    e.annulerSuppression();
    expect(e.vue().suppression).toBeNull();
    e.demanderSuppression("a");
    expect(e.confirmerSuppression()).toBe("a");
    expect(e.vue().suppression).toBeNull();
    expect(e.confirmerSuppression()).toBeNull();
  });
});
