// Les Input Devices génériques (PRD M15, ticket 0, CA-5) : un registre découvre les appareils et ne
// branche que l'Input Device actif sur la CiblePlatine. L'actif est celui choisi dans les Réglages
// s'il est connecté ; sans choix, une platine branchée l'emporte sur le clavier.

import { describe, expect, it } from "vitest";
import { message } from "../../src/i18n/message";
import {
  type CiblePlatine,
  type InputDevice,
  InputDevices,
  type EtatLumiere,
  LumiereEuphoria,
  lumiereEuphoria,
  REPOS,
  type TypeInputDevice,
} from "../../src/jeu/input-devices";
import type { EtatPlatine } from "../../src/moteur/commandes";

function cible(): CiblePlatine & { etats: EtatPlatine[] } {
  const etats: EtatPlatine[] = [];
  return { etats, input: (e) => void etats.push({ ...e }) };
}

/** Un Input Device de test : `pousser` envoie un Turntable State s'il est branché. */
class Faux implements InputDevice {
  private abonnes = new Set<(connecte: boolean) => void>();
  private branche: CiblePlatine | null = null;
  branchements = 0;

  constructor(
    readonly type: TypeInputDevice,
    readonly id: string,
    public connecte = true,
    readonly nom = message("reglages.platines.absent", { appareil: `${type} ${id}` }),
  ) {}

  surConnexion(abonne: (connecte: boolean) => void): () => void {
    this.abonnes.add(abonne);
    return () => void this.abonnes.delete(abonne);
  }

  brancher(c: CiblePlatine): () => void {
    this.branche = c;
    this.branchements++;
    return () => void (this.branche = null);
  }

  get estBranche(): boolean {
    return this.branche !== null;
  }

  pousser(buttons: number): void {
    this.branche?.input({ buttons, platterSpeed: 0, crossfader: 0, effectsDial: 0 });
  }

  connecter(connecte: boolean): void {
    this.connecte = connecte;
    for (const a of this.abonnes) a(connecte);
  }
}

describe("InputDevices", () => {
  it("branche le clavier seul quand rien d'autre n'est connu", () => {
    const clavier = new Faux("clavier", "clavier");
    const r = new InputDevices(clavier);
    const c = cible();
    r.brancher(c);
    clavier.pousser(1);
    expect(r.actif).toBe(clavier);
    expect(c.etats).toEqual([{ ...REPOS, buttons: 1 }]);
  });

  it("ne branche que l'actif : une platine branchée l'emporte sur le clavier sans choix", () => {
    const clavier = new Faux("clavier", "clavier");
    const xbox = new Faux("xbox", "xbox-0");
    const r = new InputDevices(clavier);
    r.ajouter(xbox);
    const c = cible();
    r.brancher(c);
    clavier.pousser(1);
    xbox.pousser(2);
    expect(r.actif).toBe(xbox);
    expect(clavier.estBranche).toBe(false);
    expect(c.etats).toEqual([{ ...REPOS, buttons: 2 }]);
  });

  it("dans les menus, ne branche pas le clavier, mais branche une platine dès qu'elle arrive", () => {
    const clavier = new Faux("clavier", "clavier");
    const xbox = new Faux("xbox", "xbox-0", false);
    const r = new InputDevices(clavier);
    r.ajouter(xbox);
    const c = cible();
    r.brancher(c, { sansClavier: true });
    expect(clavier.estBranche).toBe(false);
    xbox.connecter(true);
    expect(xbox.estBranche).toBe(true);
    xbox.connecter(false);
    expect(clavier.estBranche).toBe(false);
  });

  it("suit le choix des Réglages, et revient à l'automatique si l'appareil choisi n'est pas connecté", () => {
    const clavier = new Faux("clavier", "clavier");
    const wii = new Faux("wii", "wii-0");
    const r = new InputDevices(clavier);
    r.ajouter(wii);
    r.choisir("clavier");
    expect(r.actif).toBe(clavier);
    r.choisir("absent");
    expect(r.actif).toBe(wii);
    r.choisir(null);
    expect(r.actif).toBe(wii);
  });

  it("rebranche à la connexion et à la déconnexion d'une platine, en relâchant tout au passage", () => {
    const clavier = new Faux("clavier", "clavier");
    const wii = new Faux("wii", "wii-0", false);
    const r = new InputDevices(clavier);
    r.ajouter(wii);
    const c = cible();
    r.brancher(c);
    expect(r.actif).toBe(clavier);
    clavier.pousser(8);

    wii.connecter(true);
    expect(clavier.estBranche).toBe(false);
    expect(wii.estBranche).toBe(true);
    // Le bouton tenu au clavier ne reste pas appuyé : chaque Turntable State est complet.
    expect(c.etats.at(-1)).toEqual(REPOS);

    wii.connecter(false);
    expect(wii.estBranche).toBe(false);
    expect(clavier.estBranche).toBe(true);
  });

  it("n'envoie rien au branchement : la Partie au clavier reste inchangée", () => {
    const r = new InputDevices(new Faux("clavier", "clavier"));
    const c = cible();
    r.brancher(c);
    expect(c.etats).toEqual([]);
  });

  it("débranche l'actif, puis ne rebranche plus rien", () => {
    const clavier = new Faux("clavier", "clavier");
    const xbox = new Faux("xbox", "xbox-0", false);
    const r = new InputDevices(clavier);
    r.ajouter(xbox);
    const debrancher = r.brancher(cible());
    debrancher();
    expect(clavier.estBranche).toBe(false);
    xbox.connecter(true);
    expect(xbox.estBranche).toBe(false);
  });

  it("change d'actif quand le choix change pendant la Partie", () => {
    const clavier = new Faux("clavier", "clavier");
    const xbox = new Faux("xbox", "xbox-0");
    const r = new InputDevices(clavier);
    r.ajouter(xbox);
    r.brancher(cible());
    r.choisir("clavier");
    expect(clavier.estBranche).toBe(true);
    expect(xbox.estBranche).toBe(false);
    // Le même choix ne rebranche pas.
    r.choisir("clavier");
    expect(clavier.branchements).toBe(1);
  });

  it("retire un appareil, et prévient ses abonnés de chaque changement", () => {
    const clavier = new Faux("clavier", "clavier");
    const xbox = new Faux("xbox", "xbox-0");
    const r = new InputDevices(clavier);
    let changements = 0;
    r.abonner(() => changements++);
    r.ajouter(xbox);
    expect(r.appareils).toEqual([clavier, xbox]);
    xbox.connecter(false);
    r.retirer("xbox-0");
    expect(r.appareils).toEqual([clavier]);
    expect(r.actif).toBe(clavier);
    expect(changements).toBe(3);
    // Un appareil retiré ne prévient plus le registre.
    xbox.connecter(true);
    expect(changements).toBe(3);
  });

  it("ne garde le clavier qu'une fois, et refuse de le retirer", () => {
    const clavier = new Faux("clavier", "clavier");
    const r = new InputDevices(clavier);
    r.retirer("clavier");
    expect(r.appareils).toEqual([clavier]);
  });

  it("branche une source de découverte, qui ajoute et retire ses appareils", () => {
    const r = new InputDevices(new Faux("clavier", "clavier"));
    const wii = new Faux("wii", "wii-0");
    let arretee = false;
    const arreter = r.ajouterSource((appareils) => {
      appareils.ajouter(wii);
      return () => {
        arretee = true;
        appareils.retirer(wii.id);
      };
    });
    expect(r.actif).toBe(wii);
    arreter();
    expect(arretee).toBe(true);
    expect(r.appareils.map((a) => a.id)).toEqual(["clavier"]);
  });
});

describe("lumiereEuphoria (PRD M15, CA-9)", () => {
  it("est éteinte sans segment, allumée avec au moins un, clignotante pendant l'Euphoria", () => {
    expect(lumiereEuphoria(null)).toBe("eteinte");
    expect(lumiereEuphoria({ euphoriaSegments: 0, euphoriaActive: false })).toBe("eteinte");
    expect(lumiereEuphoria({ euphoriaSegments: 1, euphoriaActive: false })).toBe("allumee");
    expect(lumiereEuphoria({ euphoriaSegments: 3, euphoriaActive: false })).toBe("allumee");
    expect(lumiereEuphoria({ euphoriaSegments: 0, euphoriaActive: true })).toBe("clignotante");
    expect(lumiereEuphoria({ euphoriaSegments: 2, euphoriaActive: true })).toBe("clignotante");
  });
});

describe("LumiereEuphoria", () => {
  function eclairable(id: string): InputDevice & { lumieres: EtatLumiere[] } {
    const lumieres: EtatLumiere[] = [];
    return {
      type: "xbox",
      id,
      nom: message("reglages.platines.absent", { appareil: id }),
      connecte: true,
      surConnexion: () => () => {},
      brancher: () => () => {},
      lumieres,
      eclairer: (e) => void lumieres.push(e),
    };
  }

  it("n'éclaire l'appareil actif qu'au changement, éteint l'ancien actif, et s'éteint à la fin", () => {
    const a = eclairable("a");
    const b = eclairable("b");
    const l = new LumiereEuphoria();
    l.maj(a, { euphoriaSegments: 1, euphoriaActive: false });
    l.maj(a, { euphoriaSegments: 2, euphoriaActive: false });
    l.maj(a, { euphoriaSegments: 2, euphoriaActive: true });
    expect(a.lumieres).toEqual(["allumee", "clignotante"]);
    l.maj(b, { euphoriaSegments: 0, euphoriaActive: true });
    expect(a.lumieres.at(-1)).toBe("eteinte");
    expect(b.lumieres).toEqual(["clignotante"]);
    l.eteindre();
    l.eteindre();
    expect(b.lumieres).toEqual(["clignotante", "eteinte"]);
  });

  it("s'éteint à la fin de l'Euphoria, sans attendre la fin de la Partie", () => {
    const a = eclairable("a");
    const l = new LumiereEuphoria();
    l.maj(a, { euphoriaSegments: 0, euphoriaActive: false });
    expect(a.lumieres).toEqual([]);
    l.maj(a, { euphoriaSegments: 0, euphoriaActive: true });
    l.maj(a, { euphoriaSegments: 0, euphoriaActive: false });
    l.maj(a, { euphoriaSegments: 0, euphoriaActive: false });
    expect(a.lumieres).toEqual(["clignotante", "eteinte"]);
    // Un segment gagné pendant l'Euphoria la laisse allumée.
    l.maj(a, { euphoriaSegments: 1, euphoriaActive: true });
    l.maj(a, { euphoriaSegments: 1, euphoriaActive: false });
    expect(a.lumieres.slice(2)).toEqual(["clignotante", "allumee"]);
  });

  it("ignore un appareil sans lumière", () => {
    const l = new LumiereEuphoria();
    const clavier = new Faux("clavier", "clavier");
    expect(() => l.maj(clavier, { euphoriaSegments: 1, euphoriaActive: false })).not.toThrow();
    expect(() => l.eteindre()).not.toThrow();
  });
});
