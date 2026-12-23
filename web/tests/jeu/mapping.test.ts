// Le mapping du clavier et son remappage (PRD M16, ticket 4, CA-9) : une touche par action, stockée
// par `code` ; un conflit échange les deux touches ; Échap (pause) reste fixe ; « Par défaut » remet
// le mapping de M7b ; libellés par la disposition du clavier, avec le `code` en repli.

import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  CaptureTouche,
  libelle,
  MAPPING_PAR_DEFAUT,
  mappingLu,
  remapper,
  TOUCHE_PAUSE,
  type Mapping,
} from "../../src/jeu/mapping";

describe("mapping par défaut", () => {
  it("est celui de M7b (A S D, Espace et les flèches), avec R pour le Rewind", () => {
    expect(MAPPING_PAR_DEFAUT).toEqual({
      green: "KeyA",
      red: "KeyS",
      blue: "KeyD",
      euphoria: "Space",
      crossfaderGauche: "ArrowLeft",
      crossfaderDroite: "ArrowRight",
      scratchAvant: "ArrowUp",
      scratchArriere: "ArrowDown",
      rewind: "KeyR",
    });
  });

  it("a une touche distincte par action, et aucune n'est Échap", () => {
    const codes = ACTIONS.map((a) => MAPPING_PAR_DEFAUT[a]);
    expect(new Set(codes).size).toBe(ACTIONS.length);
    expect(codes).not.toContain(TOUCHE_PAUSE);
  });
});

describe("remapper (CA-9)", () => {
  it("donne la touche à l'action, sans toucher les autres", () => {
    const m = remapper(MAPPING_PAR_DEFAUT, "green", "KeyJ");
    expect(m).toEqual({ ...MAPPING_PAR_DEFAUT, green: "KeyJ" });
  });

  it("échange les deux touches en cas de conflit", () => {
    const m = remapper(MAPPING_PAR_DEFAUT, "green", "KeyS");
    expect(m.green).toBe("KeyS");
    expect(m.red).toBe("KeyA");
    expect(new Set(Object.values(m)).size).toBe(ACTIONS.length);
  });

  it("ne change rien si l'action a déjà la touche", () => {
    expect(remapper(MAPPING_PAR_DEFAUT, "euphoria", "Space")).toEqual(MAPPING_PAR_DEFAUT);
  });

  it("garde Échap fixe : la touche de la pause ne se donne à aucune action", () => {
    expect(remapper(MAPPING_PAR_DEFAUT, "blue", TOUCHE_PAUSE)).toEqual(MAPPING_PAR_DEFAUT);
  });

  it("ne modifie pas le mapping reçu", () => {
    const avant = { ...MAPPING_PAR_DEFAUT };
    remapper(MAPPING_PAR_DEFAUT, "green", "KeyS");
    expect(MAPPING_PAR_DEFAUT).toEqual(avant);
  });

  it("revient au mapping par défaut après plusieurs remappages", () => {
    let m: Mapping = MAPPING_PAR_DEFAUT;
    m = remapper(m, "green", "KeyJ");
    m = remapper(m, "scratchAvant", "KeyJ");
    expect(m).not.toEqual(MAPPING_PAR_DEFAUT);
    expect(mappingLu(undefined)).toEqual(MAPPING_PAR_DEFAUT);
  });
});

describe("mappingLu", () => {
  it("relit un mapping gardé", () => {
    const m = remapper(MAPPING_PAR_DEFAUT, "green", "KeyJ");
    expect(mappingLu(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });

  it("complète une action absente par sa touche par défaut", () => {
    const partiel: Partial<Record<keyof Mapping, string>> = { ...MAPPING_PAR_DEFAUT };
    delete partiel.euphoria;
    expect(mappingLu(partiel)).toEqual(MAPPING_PAR_DEFAUT);
  });

  describe("un mapping gardé d'avant la touche Rewind", () => {
    const ancien = (touches: Partial<Mapping> = {}) => {
      const garde: Partial<Record<keyof Mapping, string>> = { ...MAPPING_PAR_DEFAUT, ...touches };
      delete garde.rewind;
      return garde;
    };

    it("reçoit R", () => {
      expect(mappingLu(ancien({ green: "KeyJ" }))).toMatchObject({ green: "KeyJ", rewind: "KeyR" });
    });

    it("garde R à l'action du joueur, et le Rewind prend Retour arrière", () => {
      expect(mappingLu(ancien({ green: "KeyR" }))).toEqual({ ...MAPPING_PAR_DEFAUT, green: "KeyR", rewind: "Backspace" });
    });
  });

  it("ignore les actions inconnues", () => {
    expect(mappingLu({ ...MAPPING_PAR_DEFAUT, inconnue: "KeyZ" })).toEqual(MAPPING_PAR_DEFAUT);
  });

  it.each([null, "texte", 42, [], { green: 3 }, { green: "Escape" }, { green: "" }])(
    "rend le mapping par défaut pour une valeur illisible : %j",
    (brut) => {
      expect(mappingLu(brut)).toEqual(MAPPING_PAR_DEFAUT);
    },
  );

  it("rend le mapping par défaut si deux actions ont la même touche", () => {
    expect(mappingLu({ ...MAPPING_PAR_DEFAUT, red: "KeyA" })).toEqual(MAPPING_PAR_DEFAUT);
  });
});

describe("libelle", () => {
  it("prend le caractère de la disposition du clavier, en majuscule", () => {
    const disposition = new Map([["KeyA", "q"]]);
    expect(libelle("KeyA", disposition)).toBe("Q");
  });

  it("se replie sur le code hors de la disposition, ou sans elle", () => {
    expect(libelle("ArrowUp", new Map())).toBe("ArrowUp");
    expect(libelle("KeyA", null)).toBe("KeyA");
  });

  it("nomme l'Espace", () => {
    expect(libelle("Space", new Map([["Space", " "]]))).toBe("Space");
  });
});

describe("CaptureTouche", () => {
  function touche(code: string) {
    const e = { code, defaultPrevented: false, preventDefault: () => void (e.defaultPrevented = true) };
    return e;
  }

  it("ne capture rien avant qu'on choisisse une action", () => {
    const c = new CaptureTouche(MAPPING_PAR_DEFAUT);
    expect(c.enCours).toBeNull();
    expect(c.keydown(touche("KeyJ"))).toBe(false);
    expect(c.mapping).toEqual(MAPPING_PAR_DEFAUT);
  });

  it("donne la touche suivante à l'action choisie, par keydown, et échange en cas de conflit", () => {
    const c = new CaptureTouche(MAPPING_PAR_DEFAUT);
    c.capturer("blue");
    expect(c.enCours).toBe("blue");
    const e = touche("KeyA");
    expect(c.keydown(e)).toBe(true);
    expect(e.defaultPrevented).toBe(true);
    expect(c.enCours).toBeNull();
    expect(c.mapping).toMatchObject({ blue: "KeyA", green: "KeyD" });
  });

  it("Échap annule la capture sans rien changer", () => {
    const c = new CaptureTouche(MAPPING_PAR_DEFAUT);
    c.capturer("green");
    expect(c.keydown(touche(TOUCHE_PAUSE))).toBe(true);
    expect(c.enCours).toBeNull();
    expect(c.mapping).toEqual(MAPPING_PAR_DEFAUT);
  });

  it("« Par défaut » remet le mapping de M7b et annule la capture", () => {
    const c = new CaptureTouche(remapper(MAPPING_PAR_DEFAUT, "green", "KeyJ"));
    c.capturer("red");
    c.parDefaut();
    expect(c.enCours).toBeNull();
    expect(c.mapping).toEqual(MAPPING_PAR_DEFAUT);
  });
});
