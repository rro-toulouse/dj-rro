// CA-1 du PRD M18 : chaque clé du catalogue anglais existe dans toutes les langues, avec les mêmes
// paramètres et toutes les catégories de pluriel de la langue ; les termes invariants sont identiques
// partout. Le type des clés et de leurs paramètres (src/i18n/cles/) se déduit du catalogue anglais :
// ce test le régénère, `npx vitest run tests/i18n -u` l'écrit.

import { describe, expect, it } from "vitest";
import { LANGUES } from "../../src/i18n/langues";
import { parametres, typesDuCatalogue } from "../../src/i18n/types-du-catalogue";
import invariants from "../../src/i18n/invariants.json";

const fichiers = import.meta.glob<Record<string, unknown>>("../../src/i18n/*/*.json", { eager: true, import: "default" });

/** Les catalogues, par langue puis par écran. */
const catalogues = new Map<string, Map<string, Record<string, unknown>>>();
for (const [chemin, catalogue] of Object.entries(fichiers)) {
  const [, langue, ecran] = /\/i18n\/([^/]+)\/([^/]+)\.json$/.exec(chemin) ?? [];
  if (!catalogues.has(langue)) {
    catalogues.set(langue, new Map());
  }
  catalogues.get(langue)?.set(ecran, catalogue);
}
const anglais = catalogues.get("en") ?? new Map<string, Record<string, unknown>>();

const estPluriel = (texte: unknown): texte is Record<string, string> =>
  typeof texte === "object" && texte !== null && !Array.isArray(texte);

const textes = (texte: unknown): string[] => (estPluriel(texte) ? Object.values(texte) : [String(texte)]);

/** Les textes qui portent un terme invariant dans un autre sens : « Medium » y est un niveau de netteté, pas la Difficulté. */
const HOMONYMES: readonly string[] = ["reglages.image.moyenne"];

describe("catalogues (CA-1)", () => {
  it("il y a un dossier par langue, et rien d'autre", () => {
    expect([...catalogues.keys()].sort()).toEqual([...LANGUES].sort());
    expect(anglais.size).toBeGreaterThan(0);
  });

  it.each(LANGUES.map((l) => [l]))("%s : chaque texte est une chaîne ou un pluriel par catégorie, avec {n}", (langue) => {
    const categories = new Intl.PluralRules(langue).resolvedOptions().pluralCategories;
    for (const [ecran, catalogue] of catalogues.get(langue) ?? []) {
      for (const [cle, texte] of Object.entries(catalogue)) {
        const ou = `${langue}/${ecran}.json : ${cle}`;
        if (estPluriel(texte)) {
          expect(Object.keys(texte).sort(), ou).toEqual([...categories].sort());
          expect(Object.values(texte).every((t) => typeof t === "string"), ou).toBe(true);
          expect(parametres(texte), ou).toContain("n");
        } else {
          expect(typeof texte, ou).toBe("string");
        }
      }
    }
  });

  it.each(LANGUES.filter((l) => l !== "en").map((l) => [l]))("%s a chaque écran, chaque clé et les mêmes paramètres que l'anglais", (langue) => {
    const traduits = catalogues.get(langue) ?? new Map<string, Record<string, unknown>>();
    expect([...traduits.keys()].sort()).toEqual([...anglais.keys()].sort());
    for (const [ecran, reference] of anglais) {
      const catalogue = traduits.get(ecran) ?? {};
      expect(Object.keys(catalogue).sort(), `${langue}/${ecran}.json`).toEqual(Object.keys(reference).sort());
      for (const [cle, texte] of Object.entries(reference)) {
        const ou = `${langue}/${ecran}.json : ${cle}`;
        expect(estPluriel(catalogue[cle]), ou).toBe(estPluriel(texte));
        expect(parametres(catalogue[cle]), ou).toEqual(parametres(texte));
      }
    }
  });

  it("les termes invariants sont identiques dans toutes les langues", () => {
    expect(invariants).toEqual(
      expect.arrayContaining(["Beginner", "Easy", "Medium", "Hard", "Expert", "Perfect", "Good", "Miss", "Euphoria", "Rewind"]),
    );
    for (const [ecran, reference] of anglais) {
      for (const [cle, texte] of Object.entries(reference)) {
        if (HOMONYMES.includes(`${ecran}.${cle}`)) {
          continue;
        }
        const presents = invariants.filter((terme) => textes(texte).some((t) => new RegExp(`\\b${terme}\\b`).test(t)));
        for (const langue of LANGUES) {
          const traduit = textes(catalogues.get(langue)?.get(ecran)?.[cle]).join(" ");
          for (const terme of presents) {
            expect(traduit, `${langue}/${ecran}.json : ${cle}`).toMatch(new RegExp(`\\b${terme}\\b`));
          }
        }
      }
    }
  });

  it.each([...anglais.keys()].map((e) => [e]))("le type des clés de « %s » suit le catalogue anglais", async (ecran) => {
    await expect(typesDuCatalogue(ecran, anglais.get(ecran) ?? {})).toMatchFileSnapshot(`../../src/i18n/cles/${ecran}.ts`);
  });
});

describe("types du catalogue", () => {
  it("donne à chaque clé le nom de ses paramètres, never sans paramètre", () => {
    const types = typesDuCatalogue("essai", {
      simple: "Hello",
      nom: "Hello {nom} and {autre}, {nom}",
      "groupe.mix": { one: "{n} Mix", other: "{n} Mixes" },
    });
    expect(types).toContain('declare module "../types"');
    expect(types).toContain("essai: {");
    expect(types).toContain('"simple": never;');
    expect(types).toContain('"nom": "autre" | "nom";');
    expect(types).toContain('"groupe.mix": "n";');
  });
});
