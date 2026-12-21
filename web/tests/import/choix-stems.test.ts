// Les trois fichiers d'un Import de Stems séparés (#11) : la Lane proposée d'après les noms, et le
// titre tiré d'eux.

import { describe, expect, it } from "vitest";
import { attribuerLanes, titreDesStems } from "../../src/import/choix-stems";

describe("attribuerLanes", () => {
  it.each([
    [["drums.wav", "other.wav", "vocals.wav"], [2, 1, 0]],
    [["red.flac", "green.flac", "blue.flac"], [2, 0, 1]],
    [["Titre (Instrumental).mp3", "Titre (Vocals).mp3", "Titre (Drums).mp3"], [1, 0, 2]],
    [["morceau_voix.ogg", "morceau_batterie.ogg", "morceau_autre.ogg"], [0, 2, 1]],
  ])("%j", (noms, lanes) => {
    expect(attribuerLanes(noms)).toEqual(lanes);
  });

  it("donne aux noms muets les Lanes libres, dans l'ordre", () => {
    expect(attribuerLanes(["a.wav", "drums.wav", "b.wav"])).toEqual([0, 2, 1]);
    expect(attribuerLanes(["a.wav", "b.wav", "c.wav"])).toEqual([0, 1, 2]);
  });

  it("la batterie passe avant la basse pour red", () => {
    expect(attribuerLanes(["bass.wav", "drums.wav", "vocals.wav"])).toEqual([1, 2, 0]);
  });
});

describe("titreDesStems", () => {
  it.each([
    [["Mon Titre (Vocals).mp3", "Mon Titre (Other).mp3", "Mon Titre (Drums).mp3"], "Mon Titre"],
    [["Artiste - Titre_vocals.wav", "x.wav", "y.wav"], "Artiste - Titre"],
    [["The Other Side - drums.wav", "x.wav", "y.wav"], "The Other Side"],
    [["vocals.wav", "other.wav", "drums.wav"], ""],
  ])("%j", (noms, titre) => {
    expect(titreDesStems(noms)).toBe(titre);
  });
});
