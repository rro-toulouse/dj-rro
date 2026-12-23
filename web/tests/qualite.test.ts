// Ce que le jeu lâche quand les frames durent trop (ADR 0022).

import { afterEach, describe, expect, it, vi } from "vitest";
import { etapeDuNavigateur, type MemoireEtape, Qualite } from "../src/art/qualite";

/** Le nombre de baisses annoncées sur `n` frames de `ms`. */
function jouer(q: Qualite, n: number, ms: number): number {
  let baisses = 0;
  for (let i = 0; i < n; i++) {
    baisses += q.mesurer(ms) ? 1 : 0;
  }
  return baisses;
}

const etat = ({ nettete, remanence, echelle, signal }: Qualite) => ({ nettete, remanence, echelle, signal });

/** L'état au départ, puis après chaque baisse, sur une machine toujours trop lente. */
function descente(q: Qualite): ReturnType<typeof etat>[] {
  const etats = [etat(q)];
  while (jouer(q, 60, 30) === 1) {
    etats.push(etat(q));
  }
  return etats;
}

describe("Qualite", () => {
  it("garde tout à 60 images par seconde", () => {
    const q = new Qualite();
    expect(jouer(q, 600, 16.7)).toBe(0);
    expect(etat(q)).toEqual({ nettete: "haute", remanence: true, echelle: 1, signal: true });
  });

  it("lâche, dans l'ordre : un niveau de netteté, la rémanence, le bloom, la netteté, puis le Signal", () => {
    expect(descente(new Qualite())).toEqual([
      { nettete: "haute", remanence: true, echelle: 1, signal: true },
      { nettete: "moyenne", remanence: true, echelle: 1, signal: true },
      { nettete: "moyenne", remanence: false, echelle: 1, signal: true },
      { nettete: "moyenne", remanence: false, echelle: 0.5, signal: true },
      { nettete: "moyenne", remanence: false, echelle: 0.25, signal: true },
      { nettete: "basse", remanence: false, echelle: 0.25, signal: true },
      { nettete: "basse", remanence: false, echelle: 0.25, signal: false },
    ]);
  });

  it("ne touche jamais à une netteté forcée, et lâche quand même les effets", () => {
    for (const nettete of ["basse", "moyenne", "haute"] as const) {
      expect(descente(new Qualite(nettete))).toEqual([
        { nettete, remanence: true, echelle: 1, signal: true },
        { nettete, remanence: false, echelle: 1, signal: true },
        { nettete, remanence: false, echelle: 0.5, signal: true },
        { nettete, remanence: false, echelle: 0.25, signal: true },
        { nettete, remanence: false, echelle: 0.25, signal: false },
      ]);
    }
  });

  it("baisse aussi sur une machine sans carte graphique, à 3 images par seconde", () => {
    const q = new Qualite();
    expect(jouer(q, 60, 300)).toBe(1);
    expect(q.nettete).toBe("moyenne");
  });

  it("passe d'Auto à un niveau forcé, et retrouve en revenant le niveau que la machine tient", () => {
    const q = new Qualite();
    jouer(q, 60, 30);
    q.forcer("haute");
    expect(etat(q)).toEqual({ nettete: "haute", remanence: true, echelle: 1, signal: true });
    expect(q.netteteAuto).toBe("moyenne");
    jouer(q, 60, 30);
    expect(etat(q)).toEqual({ nettete: "haute", remanence: false, echelle: 1, signal: true });
    q.forcer(null);
    expect(etat(q)).toEqual({ nettete: "moyenne", remanence: false, echelle: 1, signal: true });
  });

  it("garde sa mesure en cours quand le même choix est répété", () => {
    const q = new Qualite();
    jouer(q, 59, 30);
    q.forcer(null);
    expect(jouer(q, 1, 30)).toBe(1);
  });

  it("ne remonte pas pendant une Partie quand les frames redeviennent rapides", () => {
    const q = new Qualite();
    jouer(q, 120, 30);
    const apres = etat(q);
    expect(jouer(q, 600, 16)).toBe(0);
    expect(etat(q)).toEqual(apres);
  });

  it("dit combien d'étapes sont lâchées, sur combien", () => {
    const q = new Qualite();
    expect(q.baisses).toEqual({ faites: 0, total: 6 });
    jouer(q, 120, 30);
    expect(q.baisses).toEqual({ faites: 2, total: 6 });
    expect(new Qualite("haute").baisses).toEqual({ faites: 0, total: 4 });
  });

  it("ignore quelques à-coups et les intervalles d'un onglet caché", () => {
    const q = new Qualite();
    for (let i = 0; i < 600; i++) {
      q.mesurer(i % 10 === 0 ? 40 : 16);
      q.mesurer(1000);
    }
    expect(q.baisses.faites).toBe(0);
  });
});

/** Une Partie finie, d'une fenêtre de mesure, dont les frames durent `ms`. */
function partie(q: Qualite, ms: number): void {
  q.commencer();
  jouer(q, 60, ms);
  q.finir();
}

/** Une Partie finie sur une machine qui ne tient pas le jeu tant que moins de `tenues` étapes sont lâchées. */
function partieSur(q: Qualite, tenues: number): number {
  let baisses = 0;
  q.commencer();
  for (let i = 0; i < 600; i++) {
    baisses += q.mesurer(q.baisses.faites < tenues ? 30 : 16) ? 1 : 0;
  }
  q.finir();
  return baisses;
}

function memoire(etape = 0): MemoireEtape & { etape: number } {
  return {
    etape,
    lire() {
      return this.etape;
    },
    garder(e) {
      this.etape = e;
    },
  };
}

describe("Qualite, d'une Partie à la suivante", () => {
  it("remonte d'une étape par Partie sans baisse, jusqu'en haut", () => {
    const q = new Qualite();
    q.commencer();
    jouer(q, 180, 30);
    q.finir();
    const faites = [q.baisses.faites];
    for (let i = 0; i < 4; i++) {
      partie(q, 16);
      faites.push(q.baisses.faites);
    }
    expect(faites).toEqual([3, 2, 1, 0, 0]);
    expect(etat(q)).toEqual({ nettete: "haute", remanence: true, echelle: 1, signal: true });
  });

  it("ne remonte pas pendant une Partie, ni après une Partie abandonnée", () => {
    const q = new Qualite();
    partie(q, 30);
    q.commencer();
    jouer(q, 600, 16);
    q.commencer();
    expect(q.baisses.faites).toBe(1);
  });

  it("n'essaie qu'une fois par visite une étape que la machine ne tient pas", () => {
    for (const tenues of [1, 2, 3, 4, 5, 6]) {
      const q = new Qualite();
      expect(partieSur(q, tenues)).toBe(tenues);
      const suite = Array.from({ length: 6 }, () => partieSur(q, tenues));
      expect(suite).toEqual([0, 1, 0, 0, 0, 0]);
      expect(q.baisses.faites).toBe(tenues);
    }
  });

  it("cesse aussi de remonter quand l'étape regagnée se reperd dans une Partie abandonnée", () => {
    const q = new Qualite();
    partie(q, 30);
    partie(q, 16);
    q.commencer();
    jouer(q, 60, 30);
    partie(q, 16);
    expect(q.baisses.faites).toBe(1);
  });

  it("remonte encore quand l'étape se reperd après une Partie qui l'a tenue", () => {
    const q = new Qualite();
    partie(q, 30);
    partie(q, 16);
    partie(q, 16);
    partie(q, 30);
    partie(q, 16);
    expect(q.baisses.faites).toBe(0);
  });

  it("ne remonte pas après une Partie encore trop lente tout en bas", () => {
    const q = new Qualite(null, memoire(6));
    partie(q, 30);
    expect(q.baisses.faites).toBe(6);
  });

  it("ne regagne que les effets quand la netteté est forcée", () => {
    const q = new Qualite("haute", memoire(3));
    const faites = [q.baisses.faites];
    for (let i = 0; i < 3; i++) {
      partie(q, 16);
      faites.push(q.baisses.faites);
    }
    expect(faites).toEqual([2, 1, 0, 0]);
    expect(q.netteteAuto).toBe("moyenne");
  });

  it("repart à chaque Partie d'une mesure neuve", () => {
    const q = new Qualite();
    jouer(q, 59, 30);
    q.commencer();
    expect(jouer(q, 1, 30)).toBe(0);
  });
});

describe("l'étape gardée d'une visite à l'autre", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Un `localStorage` en mémoire. */
  function navigateur(): Map<string, string> {
    const valeurs = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (cle: string) => valeurs.get(cle) ?? null,
      setItem: (cle: string, valeur: string) => valeurs.set(cle, valeur),
    });
    return valeurs;
  }

  it("survit au rechargement, à la baisse comme à la remontée", () => {
    navigateur();
    const q = new Qualite(null, etapeDuNavigateur);
    jouer(q, 120, 30);
    const apres = etat(q);
    expect(apres).toEqual({ nettete: "moyenne", remanence: false, echelle: 1, signal: true });
    const recharge = new Qualite(null, etapeDuNavigateur);
    expect(etat(recharge)).toEqual(apres);
    partie(recharge, 16);
    expect(new Qualite(null, etapeDuNavigateur).baisses.faites).toBe(1);
  });

  it("part en haute quand la valeur est illisible", () => {
    const valeurs = navigateur();
    jouer(new Qualite(null, etapeDuNavigateur), 60, 30);
    const [cle] = valeurs.keys();
    for (const illisible of ["", "abc", "-1", "1.5", "7", "NaN", "null", "{}"]) {
      valeurs.set(cle, illisible);
      expect(new Qualite(null, etapeDuNavigateur).baisses.faites, illisible).toBe(0);
    }
  });

  it("part en haute, et baisse quand même, sans localStorage", () => {
    const refuse = () => {
      throw new DOMException("denied", "SecurityError");
    };
    for (const stockage of [undefined, { getItem: refuse, setItem: refuse }]) {
      vi.stubGlobal("localStorage", stockage);
      const q = new Qualite(null, etapeDuNavigateur);
      expect(q.nettete).toBe("haute");
      expect(jouer(q, 60, 30)).toBe(1);
      expect(q.nettete).toBe("moyenne");
    }
  });

  it("n'est ni lue ni écrite sans mémoire", () => {
    const valeurs = navigateur();
    jouer(new Qualite("haute"), 60, 30);
    expect(valeurs.size).toBe(0);
  });
});
