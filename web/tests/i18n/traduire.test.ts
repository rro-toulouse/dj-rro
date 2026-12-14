// La mécanique de traduction (PRD M18, ticket 1) : la langue du joueur, les paramètres `{nom}`, les
// pluriels par `Intl.PluralRules`, les nombres par `Intl.NumberFormat`, et le repli sur l'anglais.

import { afterEach, describe, expect, it, vi } from "vitest";
import { langueLue, langueResolue } from "../../src/i18n/langues";
import { traduire } from "../../src/i18n/traduire";
import { langue, t, utiliserLangue } from "../../src/i18n/i18n.svelte";

describe("réglage langue", () => {
  it.each([["auto"], ["en"], ["fr"]])("relit %j tel quel", (brut) => {
    expect(langueLue(brut)).toBe(brut);
  });

  it.each([[undefined], [null], ["de"], [42], [{ langue: "fr" }]])("relit %j comme « auto »", (brut) => {
    expect(langueLue(brut)).toBe("auto");
  });

  it("« auto » prend le premier préfixe fr ou en du navigateur", () => {
    expect(langueResolue("auto", ["fr-FR", "en-US"])).toBe("fr");
    expect(langueResolue("auto", ["de-DE", "en-GB", "fr"])).toBe("en");
    expect(langueResolue("auto", ["de-CH", "FR-ca"])).toBe("fr");
  });

  it("« auto » retombe sur l'anglais sans langue connue", () => {
    expect(langueResolue("auto", ["de-DE", "it"])).toBe("en");
    expect(langueResolue("auto", [])).toBe("en");
  });

  it("une langue choisie ne regarde pas le navigateur", () => {
    expect(langueResolue("fr", ["en-US"])).toBe("fr");
    expect(langueResolue("en", ["fr-FR"])).toBe("en");
  });
});

describe("traduire", () => {
  const anglais = new Map<string, unknown>([
    ["ecran.simple", "Hello"],
    ["ecran.nom", "Hello {nom}, {nom}!"],
    ["ecran.mix", { one: "{n} Mix", other: "{n} Mixes" }],
    ["ecran.anglais", "Only in English"],
  ]);
  const francais = new Map<string, unknown>([
    ["ecran.simple", "Bonjour"],
    ["ecran.nom", "Bonjour {nom}, {nom} !"],
    ["ecran.mix", { one: "{n} Mix", many: "{n} de Mix", other: "{n} Mix" }],
  ]);
  const fr = { langue: "fr" as const, textes: francais, anglais };
  const en = { langue: "en" as const, textes: anglais, anglais };

  it("rend le texte de la langue", () => {
    expect(traduire(fr, "ecran.simple")).toBe("Bonjour");
    expect(traduire(en, "ecran.simple")).toBe("Hello");
  });

  it("remplace chaque paramètre", () => {
    expect(traduire(fr, "ecran.nom", { nom: "Rro" })).toBe("Bonjour Rro, Rro !");
  });

  it("choisit le pluriel par Intl.PluralRules de la langue, avec {n}", () => {
    expect(traduire(en, "ecran.mix", { n: 1 })).toBe("1 Mix");
    expect(traduire(en, "ecran.mix", { n: 3 })).toBe("3 Mixes");
    expect(traduire(fr, "ecran.mix", { n: 0 })).toBe("0 Mix");
    expect(traduire(fr, "ecran.mix", { n: 1_000_000 })).toBe("1 000 000 de Mix");
  });

  it("formate les nombres par Intl.NumberFormat de la langue", () => {
    expect(traduire(fr, "ecran.nom", { nom: 1234.5 })).toBe("Bonjour 1 234,5, 1 234,5 !");
    expect(traduire(en, "ecran.nom", { nom: 1234.5 })).toBe("Hello 1,234.5, 1,234.5!");
  });

  it("retombe sur l'anglais pour une clé absente, en avertissant", () => {
    const avertir = vi.fn();
    expect(traduire(fr, "ecran.anglais", undefined, avertir)).toBe("Only in English");
    expect(avertir).toHaveBeenCalledWith(expect.stringContaining("ecran.anglais"));
  });

  it("rend la clé elle-même si elle n'existe nulle part", () => {
    const avertir = vi.fn();
    expect(traduire(fr, "ecran.inconnue", undefined, avertir)).toBe("ecran.inconnue");
    expect(avertir).toHaveBeenCalled();
  });
});

describe("t et la langue réactive", () => {
  afterEach(() => utiliserLangue("en"));

  it("charge les catalogues de la langue, de façon asynchrone", async () => {
    await utiliserLangue("fr");
    expect(langue()).toBe("fr");
    expect(t("langue.titre")).toBe("Langue");
    await utiliserLangue("en");
    expect(langue()).toBe("en");
    expect(t("langue.titre")).toBe("Language");
  });

  it("tsc refuse une clé inconnue et un paramètre oublié (types déduits du catalogue anglais)", async () => {
    await utiliserLangue("en");
    expect(t("langue.auto", { langue: "English" })).toBe("Automatic (English)");
    // @ts-expect-error clé inconnue
    expect(t("langue.inconnue")).toBe("langue.inconnue");
    // @ts-expect-error paramètre oublié
    expect(t("langue.auto")).toBe("Automatic ({langue})");
    // @ts-expect-error paramètre en trop sur une clé sans paramètre
    expect(t("langue.titre", { n: 1 })).toBe("Language");
  });

  it("garde la dernière langue demandée quand deux chargements se croisent", async () => {
    await Promise.all([utiliserLangue("fr"), utiliserLangue("en")]);
    expect(langue()).toBe("en");
  });
});
