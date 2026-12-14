// CA-7 (PRD M16) : chaque Mix de engine/tests/golden/mixes/invalides/ est refusé par rro_page.wasm
// avec son message, chaque golden valide est accepté. Sur le vrai binaire (`npm test` le construit),
// à partir des octets bruts des fichiers.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ErreurMix, validerMix } from "../../src/bibliotheque/validation";
import { texteErreur } from "../../src/i18n/erreurs";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";

const WASM = new URL("../../../target/wasm32-unknown-unknown/release/rro_page.wasm", import.meta.url);
const module = new WebAssembly.Module(readFileSync(WASM));
const MIXES = fileURLToPath(new URL("../../../engine/tests/golden/mixes/", import.meta.url));

/** Les fichiers du dossier `nom` des Mix golden, par chemin relatif. */
function fichiers(nom: string): Map<string, Blob> {
  const dossier = join(MIXES, nom);
  return new Map(
    readdirSync(dossier, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => {
        const chemin = join(f.parentPath, f.name);
        return [relative(dossier, chemin).split(sep).join("/"), new Blob([readFileSync(chemin)])];
      }),
  );
}

describe("validerMix", () => {
  // Les messages attendus sont ceux du catalogue français, à partir du code de rro_page.wasm.
  beforeAll(() => utiliserLangue("fr"));
  afterAll(() => utiliserLangue("en"));

  const invalides: [string, RegExp[]][] = [
    ["stem-manquant", [/red\.flac/, /manquant/]],
    ["stem-44k1", [/blue\.flac/, /44\s100/, /48\s000/]],
    ["stem-mono", [/red\.flac/, /1 canal/, /stéréo/]],
    ["durees-inegales", [/green\.flac/, /43\s200/, /blue\.flac/]],
    ["format-inconnu", [/mix\.json/, /format 2/]],
    ["charts", [/chart_beginner\.json/, /zone 0/]],
    ["samples", [/samples\/01\.wav/, /stéréo/]],
    // CA-6 (PRD M17) : un Stem Opus mono, une durée différente ou un mélange FLAC/Opus est refusé.
    ["opus-mono", [/red\.opus/, /1 canal/, /stéréo/]],
    ["opus-durees-inegales", [/green\.opus/, /9\s600/, /blue\.opus/, /4\s800/]],
    ["codecs-melanges", [/green\.flac/, /blue\.opus/, /même codec/]],
    ["stem-double", [/green\.flac/, /green\.opus/, /un seul fichier/]],
  ];
  for (const [nom, attendus] of invalides) {
    it(`refuse invalides/${nom} avec son message`, async () => {
      const erreur = await validerMix(module, fichiers(`invalides/${nom}`)).then(
        () => expect.unreachable(`${nom} accepté`),
        (e: unknown) => texteErreur(e),
      );
      for (const attendu of attendus) {
        expect(erreur).toMatch(attendu);
      }
    });
  }

  // PRD M18, ticket 2 : chaque refus porte le code de rro_page.wasm et ses paramètres.
  const codes: [string, string, Record<string, unknown>][] = [
    ["stem-manquant", "FichierManquant", { fichier: "red.flac" }],
    ["stem-44k1", "FrequenceInvalide", { fichier: "blue.flac", frequence: 44100, attendue: 48000 }],
    ["stem-mono", "PasStereo", { fichier: "red.flac", canaux: 1 }],
    ["opus-mono", "PasStereo", { fichier: "red.opus", canaux: 1 }],
    ["samples", "PasStereo", { fichier: "samples/01.wav", canaux: 1 }],
    ["durees-inegales", "DureeDifferente", { reference: "green.flac", framesReference: 43200, fichier: "blue.flac", frames: 48000 }],
    ["opus-durees-inegales", "DureeDifferente", { reference: "green.opus", framesReference: 9600, fichier: "blue.opus", frames: 4800 }],
    ["format-inconnu", "FormatInconnu", { fichier: "mix.json", format: 2, attendu: 1 }],
    ["codecs-melanges", "CodecsMelanges", { reference: "green.flac", fichier: "blue.opus" }],
    ["stem-double", "StemDouble", { flac: "green.flac", opus: "green.opus" }],
    ["charts", "ChartInvalide", { fichier: "chart_beginner.json", element: "zone", index: 0, detail: expect.any(String) }],
  ];
  for (const [nom, code, params] of codes) {
    it(`refuse invalides/${nom} avec le code ${code} et ses paramètres`, async () => {
      const erreur: unknown = await validerMix(module, fichiers(`invalides/${nom}`)).then(
        () => expect.unreachable(`${nom} accepté`),
        (e: unknown) => e,
      );
      expect(erreur).toBeInstanceOf(ErreurMix);
      expect(erreur).toMatchObject({ code, params });
    });
  }

  /** L'erreur de la validation des fichiers `f`. */
  async function refus(f: Map<string, Blob>): Promise<ErreurMix> {
    return validerMix(module, f).then(
      () => expect.unreachable("Mix accepté"),
      (e: unknown) => {
        expect(e).toBeInstanceOf(ErreurMix);
        return e as ErreurMix;
      },
    );
  }

  it("refuse un Mix sans mix.json avec FichierManquant", async () => {
    const f = fichiers("sinus-3-lanes");
    f.delete("mix.json");
    expect(await refus(f)).toMatchObject({ code: "FichierManquant", params: { fichier: "mix.json" } });
  });

  it("refuse un mix.json hors UTF-8 avec TexteNonUtf8", async () => {
    const f = fichiers("sinus-3-lanes");
    f.set("mix.json", new Blob([new Uint8Array([0xff, 0xfe])]));
    expect(await refus(f)).toMatchObject({ code: "TexteNonUtf8", params: { fichier: "mix.json" } });
  });

  it("refuse un mix.json illisible avec JsonIllisible", async () => {
    const f = fichiers("sinus-3-lanes");
    f.set("mix.json", new Blob(["{"]));
    expect(await refus(f)).toMatchObject({ code: "JsonIllisible", params: { fichier: "mix.json", detail: expect.any(String) } });
  });

  it("refuse un Stem illisible avec AudioIllisible", async () => {
    const f = fichiers("sinus-3-lanes");
    f.set("blue.flac", new Blob(["pas du FLAC"]));
    expect(await refus(f)).toMatchObject({ code: "AudioIllisible", params: { fichier: "blue.flac", detail: expect.any(String) } });
  });

  // CA-5 (PRD M18) : le refus s'affiche dans la langue choisie, à partir du code de rro_page.wasm.
  it("affiche le refus dans la langue choisie, d'après son code (CA-5)", async () => {
    const erreur = await refus(fichiers("invalides/stem-mono"));
    expect(texteErreur(erreur)).toBe("red.flac a 1 canal, stéréo attendue");
    await utiliserLangue("en");
    expect(texteErreur(erreur)).toBe("red.flac has 1 channel, stereo expected");
    await utiliserLangue("fr");
    expect(texteErreur(erreur)).toBe("red.flac a 1 canal, stéréo attendue");
  });

  const valides: [string, string[]][] = [
    ["sinus-3-lanes", []],
    ["opus/sinus-3-lanes", []],
    ["chart", ["expert"]],
    ["fx", ["expert"]],
    ["scratch", ["expert"]],
    ...["crossfade", "euphoria", "rewind", "scratch", "taps", "tenue"].map((n): [string, string[]] => [`judge/${n}`, ["easy", "expert"]]),
  ];
  for (const [nom, difficultes] of valides) {
    it(`accepte ${nom}`, async () => {
      const mix = await validerMix(module, fichiers(nom));
      expect(mix.difficultes).toEqual(difficultes);
      expect(mix.frames).toBeGreaterThan(0);
    });
  }

  it("lit le titre et l'artiste de mix.json", async () => {
    const f = fichiers("sinus-3-lanes");
    f.set("mix.json", new Blob(['{"format": 1, "title": "Le titre", "artist": "L\'artiste"}']));
    expect(await validerMix(module, f)).toMatchObject({ titre: "Le titre", artiste: "L'artiste" });
  });

  it("lit la licence de mix.json, sans changer le format", async () => {
    const f = fichiers("sinus-3-lanes");
    const licence = { spdx: "CC-BY-SA-4.0", auteur: "Une Artiste", source: "https://exemple.org/morceau" };
    f.set("mix.json", new Blob([JSON.stringify({ format: 1, title: "T", artist: "A", licence })]));
    expect(await validerMix(module, f)).toMatchObject({ titre: "T", artiste: "A", licence });
  });

  it("un Mix sans licence est accepté", async () => {
    expect((await validerMix(module, fichiers("sinus-3-lanes"))).licence).toBeUndefined();
  });

  it("ignore les fichiers inconnus", async () => {
    const f = fichiers("sinus-3-lanes");
    f.set("lisez-moi.txt", new Blob(["x"]));
    f.set("samples/notes.wav", new Blob(["x"]));
    await expect(validerMix(module, f)).resolves.toMatchObject({ difficultes: [] });
  });
});

describe("validerMix d'un Mix en Opus (PRD M17)", () => {
  it("lit la durée dans l'en-tête Ogg/Opus : celle du FLAC dont il est encodé, à l'échantillon près", async () => {
    const opus = await validerMix(module, fichiers("opus/sinus-3-lanes"));
    const flac = await validerMix(module, fichiers("sinus-3-lanes"));
    expect(opus.frames).toBe(flac.frames);
    expect(opus.frames).toBe(4 * 48_000);
  });
});
