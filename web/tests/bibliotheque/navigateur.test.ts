// Un navigateur trop ancien (Safari 16 sur Big Sur) est refusé avec un message clair, avant tout
// téléchargement : il n'écrit pas dans l'OPFS depuis la page, ou ne lit pas les Stems Ogg Opus.

import { describe, expect, it, vi } from "vitest";
import { Bibliotheque } from "../../src/bibliotheque/bibliotheque";
import { exigerNavigateur } from "../../src/bibliotheque/navigateur";
import type { MixLivre } from "../../src/distribution/manifeste";
import type { EntreeBibliotheque } from "../../src/sauvegarde/stockage";
import { Disque } from "./opfs-memoire";

const refus = expect.objectContaining({ cle: "erreurs.navigateur.tropAncien" });

describe("exigerNavigateur", () => {
  it("accepte un navigateur qui écrit dans l'OPFS et lit l'Ogg Opus", () => {
    expect(() => exigerNavigateur({ ecritOpfs: () => true, litOggOpus: () => true })).not.toThrow();
  });

  it.each([
    ["n'écrit pas dans l'OPFS", false, true],
    ["ne lit pas l'Ogg Opus", true, false],
  ])("refuse un navigateur qui %s", (_nom, ecrit, lit) => {
    expect(() => exigerNavigateur({ ecritOpfs: () => ecrit, litOggOpus: () => lit })).toThrow(refus);
  });
});

describe("Bibliothèque dans un navigateur refusé", () => {
  function ouvrir() {
    const disque = new Disque();
    const telecharger = vi.fn(async () => new Response(""));
    const stockage = {
      mix: async () => undefined,
      mixes: async () => [],
      ajouterMix: async () => {},
      remplacerMix: async () => {},
      supprimerMix: async () => {},
    };
    const navigateur = disque.stockage();
    const bibliotheque = new Bibliotheque({
      opfs: disque.opfs,
      stockage,
      valider: () => Promise.reject(new Error("valider ne doit pas être appelé")),
      navigateur,
      telecharger,
      exiger: () => exigerNavigateur({ ecritOpfs: () => false, litOggOpus: () => false }),
    });
    return { bibliotheque, disque, telecharger, navigateur };
  }

  it("ne télécharge rien d'un Mix livré, et ne demande pas le stockage persistant", async () => {
    const { bibliotheque, disque, telecharger, navigateur } = ouvrir();
    await expect(bibliotheque.telechargerLivre({ empreinte: "e" } as MixLivre, { jeu: "/", contenu: "/" })).rejects.toEqual(refus);
    expect(telecharger).not.toHaveBeenCalled();
    expect(navigateur.etat.demandes).toBe(0);
    expect(disque.racine.enfants.size).toBe(0);
  });

  it("refuse aussi d'examiner, d'importer et de restaurer un Mix", async () => {
    const { bibliotheque, disque } = ouvrir();
    await expect(bibliotheque.examiner(new Map(), "nom")).rejects.toEqual(refus);
    await expect(bibliotheque.importer(new Map())).rejects.toEqual(refus);
    await expect(bibliotheque.restaurer({ empreinte: "e" } as EntreeBibliotheque, new Map())).rejects.toEqual(refus);
    expect(disque.racine.enfants.size).toBe(0);
  });
});
