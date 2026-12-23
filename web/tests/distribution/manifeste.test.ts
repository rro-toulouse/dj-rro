// Le manifeste des Mix livrés (PRD M17, ticket 3) : `content/manifeste.json`, servi avec le jeu. Il
// est lu et vérifié avant que la Bibliothèque s'en serve : une entrée mal formée le refuse en entier.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chargerManifeste, lireManifeste, type MixLivre } from "../../src/distribution/manifeste";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";

// Les erreurs affichées se lisent en français (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

const LIVRE: MixLivre = {
  slug: "judge-taps",
  empreinte: "a".repeat(64),
  titre: "Judge Taps",
  artiste: "rro",
  licence: { spdx: "CC-BY-4.0", auteur: "rro", source: "https://example.org/" },
  charts: [
    { difficulte: "easy", empreinteChart: "b".repeat(64) },
    { difficulte: "expert", empreinteChart: "c".repeat(64) },
  ],
  audio: ["green.opus", "blue.opus", "red.opus", "samples/01.wav"],
  taille: 14_000_000,
  duree: 222.5,
};

const manifeste = (...mixes: unknown[]) => ({ format: 1, mixes });

describe("lireManifeste", () => {
  it("lit les Mix livrés", () => {
    expect(lireManifeste(manifeste(LIVRE))).toEqual([LIVRE]);
  });

  it("accepte un manifeste sans Mix", () => {
    expect(lireManifeste(manifeste())).toEqual([]);
  });

  it("refuse un format inconnu", () => {
    expect(() => lireManifeste({ format: 2, mixes: [] })).toThrow(/format/);
  });

  it.each([
    ["une Empreinte qui n'est pas un SHA-256", { empreinte: "xyz" }],
    ["un slug qui sort de content/", { slug: "../secret" }],
    ["un audio hors du format natif", { audio: ["green.opus", "../../etc/passwd"] }],
    ["une Difficulté inconnue", { charts: [{ difficulte: "legend", empreinteChart: "b".repeat(64) }] }],
    ["une taille négative", { taille: -1 }],
    ["une durée négative", { duree: -1 }],
    ["une durée absente", { duree: undefined }],
    ["un titre absent", { titre: undefined }],
  ])("refuse %s", (_, ecart) => {
    expect(() => lireManifeste(manifeste({ ...LIVRE, ...ecart }))).toThrow(/manifeste/);
  });

  it("refuse deux Mix de même Empreinte", () => {
    expect(() => lireManifeste(manifeste(LIVRE, { ...LIVRE, slug: "autre" }))).toThrow(/deux fois/);
  });
});

describe("chargerManifeste", () => {
  it("lit le manifeste à l'URL donnée", async () => {
    const demandes: string[] = [];
    const livres = await chargerManifeste("/content/manifeste.json", async (url) => {
      demandes.push(url);
      return Response.json(manifeste(LIVRE));
    });
    expect(livres).toEqual([LIVRE]);
    expect(demandes).toEqual(["/content/manifeste.json"]);
  });

  it("n'a aucun Mix livré sans manifeste", async () => {
    expect(await chargerManifeste("/content/manifeste.json", async () => new Response("", { status: 404 }))).toEqual([]);
  });

  it("lève une erreur lisible si le manifeste est illisible", async () => {
    await expect(chargerManifeste("/m.json", async () => new Response("pas du json"))).rejects.toThrow(/manifeste/);
    await expect(chargerManifeste("/m.json", async () => new Response("", { status: 500 }))).rejects.toThrow(/500/);
  });
});
