// Les sources d'un import (PRD M16, ticket 2) : un dossier ou un zip, dont la racine contient mix.json
// ou un unique dossier qui le contient. Les fichiers inconnus sont ignorés.

import { zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { depuisZip, fichiersDuMix } from "../../src/bibliotheque/sources";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";

// Les erreurs affichées se lisent en français (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

const blob = (t: string) => new Blob([t]);
const carte = (chemins: string[]) => new Map(chemins.map((c) => [c, blob(c)]));

describe("fichiersDuMix", () => {
  it("garde les fichiers du format natif, sans les inconnus", () => {
    const fichiers = fichiersDuMix(
      carte(["mix.json", "green.flac", "blue.flac", "red.flac", "chart_expert.json", "chart_facile.json", "samples/01.wav", "samples/1.wav", "lisez-moi.txt", "art/pochette.png"]),
    );
    expect([...fichiers.keys()].sort()).toEqual(["blue.flac", "chart_expert.json", "green.flac", "mix.json", "red.flac", "samples/01.wav"]);
  });

  it("garde les Stems en Opus (PRD M17)", () => {
    const fichiers = fichiersDuMix(carte(["mix.json", "green.opus", "blue.opus", "red.opus", "green.ogg"]));
    expect([...fichiers.keys()].sort()).toEqual(["blue.opus", "green.opus", "mix.json", "red.opus"]);
  });

  it("descend dans l'unique dossier qui contient mix.json", () => {
    const fichiers = fichiersDuMix(carte(["Mon Mix/mix.json", "Mon Mix/green.flac", "Mon Mix/samples/02.wav", "Mon Mix/notes.txt"]));
    expect([...fichiers.keys()].sort()).toEqual(["green.flac", "mix.json", "samples/02.wav"]);
  });

  it("ignore les fichiers cachés du système à côté de ce dossier", () => {
    const fichiers = fichiersDuMix(carte(["__MACOSX/Mon Mix/._mix.json", "Mon Mix/mix.json", ".DS_Store"]));
    expect([...fichiers.keys()]).toEqual(["mix.json"]);
  });

  it("refuse une source sans mix.json", () => {
    expect(() => fichiersDuMix(carte(["green.flac"]))).toThrow(/mix\.json/);
  });

  it("refuse deux dossiers candidats", () => {
    expect(() => fichiersDuMix(carte(["a/mix.json", "b/mix.json"]))).toThrow(/mix\.json/);
  });
});

describe("depuisZip", () => {
  it("lit les fichiers d'un zip, dossiers compris", async () => {
    const zip = zipSync({ "Mix/mix.json": new TextEncoder().encode("{}"), "Mix/samples/01.wav": new Uint8Array([1, 2, 3]), "Mix/vide/": new Uint8Array() });
    const fichiers = await depuisZip(new Blob([zip]));
    expect([...fichiers.keys()].sort()).toEqual(["Mix/mix.json", "Mix/samples/01.wav"]);
    expect(new Uint8Array(await fichiers.get("Mix/samples/01.wav")!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("refuse un fichier qui n'est pas un zip", async () => {
    await expect(depuisZip(blob("pas un zip"))).rejects.toThrow(/zip/);
  });
});
