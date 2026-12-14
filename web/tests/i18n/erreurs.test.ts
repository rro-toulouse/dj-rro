// Les messages d'erreur affichés (PRD M18, ticket 6) : une erreur porte une clé du catalogue
// `erreurs` et ses paramètres, traduits à l'affichage par `texteErreur`. Chaque code de rro_page.wasm
// a sa clé, avec ses paramètres : le test lit les codes dans le Rust et leurs paramètres dans
// docs/web/page.md.

import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import en from "../../src/i18n/en/erreurs.json";
import { ErreurJoueur, texteErreur } from "../../src/i18n/erreurs";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { parametres } from "../../src/i18n/types-du-catalogue";
import { ErreurPage } from "../../src/partie/juge-page";

const lire = (chemin: string) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8");

/** Les codes que rro_page.wasm peut renvoyer, lus dans engine/rro-page/src/erreurs.rs. */
const codesDuRust = [...lire("engine/rro-page/src/erreurs.rs").matchAll(/"([A-Z][A-Za-z0-9]+)",\s*json!/g)].map((m) => m[1]);

/** Les paramètres de chaque code, d'après les tables de docs/web/page.md, « Errors ». */
const parametresDocumentes = new Map<string, Set<string>>();
for (const [, code, params] of lire("docs/web/page.md").matchAll(/^\| `([A-Z][A-Za-z0-9]+)` \| ([^|]*) \|/gm)) {
  const noms = [...params.matchAll(/`(\w+)`/g)].map((m) => m[1]);
  parametresDocumentes.set(code, new Set([...(parametresDocumentes.get(code) ?? []), ...noms]));
}

const catalogue = en as Record<string, unknown>;

afterEach(async () => {
  await utiliserLangue("en");
});

describe("codes de rro_page.wasm", () => {
  it("le Rust en donne, et la doc les décrit tous", () => {
    expect(codesDuRust.length).toBeGreaterThanOrEqual(15);
    expect([...parametresDocumentes.keys()].sort()).toEqual([...new Set(codesDuRust)].sort());
  });

  it.each([...new Set(codesDuRust)].map((c) => [c]))("%s a sa clé, avec les paramètres du code", (code) => {
    const cles = Object.keys(catalogue).filter((c) => c === `mix.${code}` || c.startsWith(`mix.${code}.`));
    expect(cles).toContain(`mix.${code}`);
    for (const cle of cles) {
      // `n` porte le pluriel d'un nombre du code ; `fichier` vaut « chart » quand le code n'en a pas.
      const permis = new Set([...(parametresDocumentes.get(code) ?? []), "n", "fichier"]);
      for (const nom of parametres(catalogue[cle])) {
        expect(permis, `${cle} : {${nom}}`).toContain(nom);
      }
    }
  });
});

describe("texteErreur", () => {
  it("traduit une ErreurJoueur dans la langue active, à l'affichage", async () => {
    const e = new ErreurJoueur("erreurs.partie.chartManquant", {
      difficulte: "expert",
      titre: "Sinus",
    });
    await utiliserLangue("fr");
    expect(texteErreur(e)).toBe("Le Chart expert de « Sinus » manque.");
    await utiliserLangue("en");
    expect(texteErreur(e)).toBe("The expert Chart of “Sinus” is missing.");
  });

  it("traduit une erreur en paramètre, une cause par exemple", async () => {
    const cause = new ErreurJoueur("erreurs.manifeste.indisponible", {
      statut: 503,
    });
    await utiliserLangue("fr");
    expect(texteErreur(new ErreurJoueur("erreurs.livres.indisponibles", { cause }))).toBe(
      "Mix livrés indisponibles : le manifeste des Mix livrés est indisponible (HTTP 503).",
    );
  });

  it("traduit un code de rro_page.wasm, avec le pluriel de ses nombres", async () => {
    const mono = new ErreurPage({
      code: "PasStereo",
      params: { fichier: "red.flac", canaux: 1 },
      message: "",
    });
    const six = new ErreurPage({
      code: "PasStereo",
      params: { fichier: "red.flac", canaux: 6 },
      message: "",
    });
    await utiliserLangue("fr");
    expect(texteErreur(mono)).toBe("red.flac a 1 canal, stéréo attendue");
    expect(texteErreur(six)).toBe("red.flac a 6 canaux, stéréo attendue");
    await utiliserLangue("en");
    expect(texteErreur(mono)).toBe("red.flac has 1 channel, stereo expected");
  });

  it("nomme l'élément d'un Chart refusé, et le Chart quand le code n'a pas de fichier", async () => {
    await utiliserLangue("en");
    const element = {
      code: "ChartInvalide",
      message: "",
      params: {
        fichier: "chart_easy.json",
        element: "zone",
        index: 0,
        detail: "x",
      },
    };
    expect(texteErreur(new ErreurPage(element))).toBe("chart_easy.json: zone 0: x");
    const document = {
      code: "ChartInvalide",
      message: "",
      params: { element: null, index: null, detail: "y" },
    };
    expect(texteErreur(new ErreurPage(document))).toBe("chart: y");
  });

  it("montre une erreur interne, en anglais, derrière un texte traduit", async () => {
    await utiliserLangue("fr");
    expect(texteErreur(new Error("no Partie"))).toBe("Erreur inattendue : no Partie");
    expect(texteErreur("boum")).toBe("Erreur inattendue : boum");
  });
});
