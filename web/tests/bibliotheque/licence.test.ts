// La licence d'un Mix (PRD M17, ticket 2) : le champ `licence` de mix.json, `{spdx, auteur, source}`,
// facultatif pour un Mix importé ; un Mix livré n'a que CC BY 4.0, CC BY-SA 4.0 ou une autorisation
// écrite, ni NC ni ND.

import { describe, expect, it } from "vitest";
import { licenceAcceptee, lireLicence } from "../../src/bibliotheque/licence";

const CC_BY = { spdx: "CC-BY-4.0", auteur: "Une Artiste", source: "https://exemple.org/morceau" };

describe("lireLicence", () => {
  it("lit le champ licence de mix.json", () => {
    expect(lireLicence({ format: 1, title: "T", licence: CC_BY })).toEqual(CC_BY);
  });

  it("ne garde que spdx, auteur et source", () => {
    expect(lireLicence({ licence: { ...CC_BY, note: "x" } })).toEqual(CC_BY);
  });

  it("rend undefined sans licence, comme pour un Mix importé qui n'en a pas", () => {
    expect(lireLicence({ format: 1 })).toBeUndefined();
    expect(lireLicence(null)).toBeUndefined();
  });

  it("ignore une licence mal formée, comme les chargeurs ignorent les champs inconnus", () => {
    expect(lireLicence({ licence: "CC-BY-4.0" })).toBeUndefined();
    expect(lireLicence({ licence: { spdx: "CC-BY-4.0", auteur: "A" } })).toBeUndefined();
    expect(lireLicence({ licence: { spdx: 4, auteur: "A", source: "s" } })).toBeUndefined();
    expect(lireLicence({ licence: { spdx: "", auteur: "A", source: "s" } })).toBeUndefined();
  });

  it("lit aussi une licence qu'un Mix livré n'aurait pas, pour l'afficher", () => {
    expect(lireLicence({ licence: { ...CC_BY, spdx: "CC-BY-NC-4.0" } })?.spdx).toBe("CC-BY-NC-4.0");
  });
});

describe("licenceAcceptee", () => {
  it("accepte CC0 1.0, CC BY 4.0, CC BY-SA 4.0 et une autorisation écrite", () => {
    for (const spdx of ["CC0-1.0", "CC-BY-4.0", "CC-BY-SA-4.0", "LicenseRef-autorisation"]) {
      expect(licenceAcceptee({ ...CC_BY, spdx }), spdx).toBe(true);
    }
  });

  it("refuse NC, ND et toute autre licence", () => {
    for (const spdx of ["CC-BY-NC-4.0", "CC-BY-ND-4.0", "CC-BY-NC-SA-4.0", "CC-BY-NC-ND-4.0", "MIT", "cc-by-4.0", "cc0-1.0"]) {
      expect(licenceAcceptee({ ...CC_BY, spdx }), spdx).toBe(false);
    }
  });
});
