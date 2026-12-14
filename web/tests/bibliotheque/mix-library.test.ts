// La Bibliothèque du navigateur (PRD M16, ticket 5) : les noms des Charts par Difficulté, les
// Difficultés dans l'ordre, un dossier sans mix.json qui n'est pas un Mix, et la Bibliothèque vide
// sans import.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { IDBFactory } from "fake-indexeddb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Bibliotheque } from "../../src/bibliotheque/bibliotheque";
import { validerMix } from "../../src/bibliotheque/validation";
import { EcranBibliotheque } from "../../src/jeu/ecran-bibliotheque";
import { DIFFICULTES, fichierDuChart } from "../../src/moteur/chargement";
import { Stockage } from "../../src/sauvegarde/stockage";
import { Disque } from "./opfs-memoire";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";

// Les erreurs affichées se lisent en français (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

const module = new WebAssembly.Module(readFileSync(new URL("../../../target/wasm32-unknown-unknown/release/rro_page.wasm", import.meta.url)));
const MIXES = fileURLToPath(new URL("../../../engine/tests/golden/mixes/", import.meta.url));

/** Les fichiers du golden `nom`, par chemin relatif, dans l'ordre de `ordre` d'abord. */
function golden(nom: string, ordre: string[] = []): Map<string, Blob> {
  const dossier = join(MIXES, nom);
  const chemins = readdirSync(dossier, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => relative(dossier, join(f.parentPath, f.name)).split(sep).join("/"))
    .sort((a, b) => (ordre.includes(b) ? 1 : 0) - (ordre.includes(a) ? 1 : 0));
  return new Map(chemins.map((c) => [c, new Blob([readFileSync(join(dossier, c))])]));
}

const titre = (fichiers: Map<string, Blob>, t: string) =>
  new Map(fichiers).set("mix.json", new Blob([JSON.stringify({ format: 1, title: t, artist: "Artiste" })]));

let stockage: Stockage;
let bibliotheque: Bibliotheque;

beforeEach(async () => {
  const disque = new Disque();
  stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
  bibliotheque = new Bibliotheque({ opfs: disque.opfs, stockage, valider: (f) => validerMix(module, f), navigateur: disque.stockage() });
});

async function ecran(): Promise<EcranBibliotheque> {
  const e = new EcranBibliotheque({ fuseau: "UTC" });
  e.charger(await stockage.mixes(), await stockage.tousLesScores());
  return e;
}

describe("MixLibrary, dans la Bibliothèque du navigateur", () => {
  it("les noms des Charts sont ceux du moteur", () => {
    // rro_core::Difficulty::name et rro_adapters::chart::chart_file_name.
    expect(DIFFICULTES.map(fichierDuChart)).toEqual([
      "chart_beginner.json",
      "chart_easy.json",
      "chart_medium.json",
      "chart_hard.json",
      "chart_expert.json",
    ]);
  });

  it("liste les Mix par titre et leurs Difficultés dans l'ordre", async () => {
    await bibliotheque.importer(titre(golden("judge/taps", ["chart_expert.json"]), "b-mix"));
    await bibliotheque.importer(titre(golden("judge/tenue"), "a-mix"));

    const vue = (await ecran()).vue();

    expect(vue.mixes.map((m) => m.titre)).toEqual(["a-mix", "b-mix"]);
    expect(vue.mixes[1].difficultes.map((d) => d.nom)).toEqual(["Easy", "Expert"]);
  });

  it("un dossier sans mix.json n'est pas un Mix", async () => {
    const source = golden("judge/taps");
    source.delete("mix.json");
    await expect(bibliotheque.importer(source)).rejects.toThrow(/mix\.json/);
    expect((await ecran()).vue().mixes).toEqual([]);
  });

  it("la Bibliothèque est vide sans import", async () => {
    expect(await bibliotheque.nettoyer()).toEqual([]);
    expect((await ecran()).vue().mixes).toEqual([]);
  });
});
