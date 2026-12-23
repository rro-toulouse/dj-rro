// Réglages de la page du jeu (PRD M14, tickets 3 et 4), lus dans l'URL : la démonstration sur une
// Timeline de test, le Thème, l'overlay de debug et le mode test. Le Mix et la Difficulté se
// choisissent dans le menu (ticket 4).

import { describe, expect, it } from "vitest";
import { reglagesDeLaPage } from "../../src/jeu/reglages";

describe("reglagesDeLaPage", () => {
  it("par défaut : le menu, au Thème Néon, sans overlay, hors mode test", () => {
    expect(reglagesDeLaPage("")).toEqual({
      demo: false,
      timeline: null,
      instant: null,
      euphorie: false,
      theme: "neon",
      debug: false,
      test: false,
      titre: true,
      contenu: null,
      reglages: false,
      nettete: null,
    });
  });

  it("lit la démonstration, le Thème, l'overlay de debug et le mode test", () => {
    expect(reglagesDeLaPage("?demo&theme=sober&debug&test")).toEqual({
      demo: true,
      timeline: null,
      instant: null,
      euphorie: false,
      theme: "sober",
      debug: true,
      test: true,
      titre: false,
      contenu: null,
      reglages: false,
      nettete: null,
    });
  });

  it("le mode test passe l'écran titre, sauf s'il le demande", () => {
    expect(reglagesDeLaPage("?test").titre).toBe(false);
    expect(reglagesDeLaPage("?test&titre").titre).toBe(true);
  });

  it("`reglages` ouvre l'écran des Réglages, sans écran titre", () => {
    expect(reglagesDeLaPage("?reglages")).toMatchObject({ reglages: true, titre: false, demo: false });
  });

  it("une Timeline de test lance la démonstration sur elle", () => {
    expect(reglagesDeLaPage("?timeline=/t.json")).toMatchObject({ demo: true, timeline: "/t.json" });
  });

  it("un instant fige la démonstration à ce temps depuis le début de la lecture (images de référence)", () => {
    expect(reglagesDeLaPage("?instant=2.5")).toMatchObject({ demo: true, instant: 2.5 });
  });

  it("euphorie met la démonstration en Euphoria (image de référence)", () => {
    expect(reglagesDeLaPage("?instant=8.25&euphorie")).toMatchObject({ demo: true, instant: 8.25, euphorie: true });
  });

  it("un instant illisible est ignoré", () => {
    expect(reglagesDeLaPage("?demo&instant=abc")).toMatchObject({ demo: true, instant: null });
    expect(reglagesDeLaPage("?instant=")).toMatchObject({ demo: false, instant: null });
  });

  it("en mode test, `contenu` remplace la base des Mix livrés (PRD M17, ticket 3), terminée par /", () => {
    expect(reglagesDeLaPage("?test&contenu=/content-test")).toMatchObject({ test: true, contenu: "/content-test/" });
    expect(reglagesDeLaPage("?contenu=/content-test/")).toMatchObject({ test: false, contenu: null });
  });

  it("lit la netteté, et ignore un niveau inconnu", () => {
    for (const nettete of ["basse", "moyenne", "haute"]) {
      expect(reglagesDeLaPage(`?nettete=${nettete}`)).toMatchObject({ nettete, demo: false });
    }
    expect(reglagesDeLaPage("?nettete=ultra").nettete).toBeNull();
    expect(reglagesDeLaPage("?nettete=").nettete).toBeNull();
  });
});
