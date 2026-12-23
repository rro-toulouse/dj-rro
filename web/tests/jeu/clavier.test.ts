// La classe Clavier (PRD M14, ticket 4, CA-6) : le mapping de M7b (KeyboardTurntableTests, Unity)
// et l'envoi du Turntable State dans le handler de la touche, sans attendre la frame suivante, avec
// une commande appliquée au prochain bloc audio (`at` = 0).

import { describe, expect, it } from "vitest";
import { message } from "../../src/i18n/message";
import { Clavier, ClavierInputDevice, ecouterPause, platineSurFile, VITESSE_SCRATCH } from "../../src/jeu/clavier";
import { type CiblePlatine, InputDevices, type InputDevice } from "../../src/jeu/input-devices";
import { MAPPING_PAR_DEFAUT, remapper } from "../../src/jeu/mapping";
import type { EtatPlatine } from "../../src/moteur/commandes";
import * as F from "../../src/moteur/format";
import { FileSab } from "../../src/temps-reel/file";

/** Une touche, comme `KeyboardEvent` : `code` est la position physique de la touche. */
function touche(code: string, repeat = false) {
  const e = { code, repeat, defaultPrevented: false, preventDefault: () => void (e.defaultPrevented = true) };
  return e;
}

function cible(): CiblePlatine & { etats: EtatPlatine[] } {
  const etats: EtatPlatine[] = [];
  return { etats, input: (e) => void etats.push({ ...e }) };
}

const REPOS: EtatPlatine = { buttons: 0, platterSpeed: 0, crossfader: 0, effectsDial: 0 };

describe("Clavier", () => {
  it("est au repos sans touche appuyée", () => {
    expect(new Clavier(cible()).etat).toEqual(REPOS);
  });

  it.each([
    ["KeyA", 1],
    ["KeyS", 2],
    ["KeyD", 4],
    ["Space", 8],
  ])("%s allume le bit %i, et le relâcher l'éteint", (code, bit) => {
    const c = new Clavier(cible());
    c.keydown(touche(code));
    expect(c.etat.buttons).toBe(bit);
    c.keyup(touche(code));
    expect(c.etat.buttons).toBe(0);
  });

  it("cumule les boutons", () => {
    const c = new Clavier(cible());
    for (const code of ["KeyA", "KeyD", "Space"]) c.keydown(touche(code));
    expect(c.etat.buttons).toBe(1 | 4 | 8);
  });

  it.each([
    ["ArrowLeft", -1],
    ["ArrowRight", 1],
    ["ArrowDown", 0],
  ])("%s place le Crossfader à %d", (code, position) => {
    const c = new Clavier(cible());
    c.keydown(touche(code));
    expect(c.etat.crossfader).toBe(position);
  });

  it("ramène le Crossfader au centre au relâcher, et le laisse au centre avec ← et → ensemble", () => {
    const c = new Clavier(cible());
    c.keydown(touche("ArrowLeft"));
    c.keyup(touche("ArrowLeft"));
    expect(c.etat.crossfader).toBe(0);
    c.keydown(touche("ArrowLeft"));
    c.keydown(touche("ArrowRight"));
    expect(c.etat.crossfader).toBe(0);
  });

  it.each([
    ["ArrowUp", VITESSE_SCRATCH],
    ["ArrowDown", -VITESSE_SCRATCH],
  ])("%s gratte à %d tour/s, et la platine s'arrête au relâcher", (code, vitesse) => {
    const c = new Clavier(cible());
    c.keydown(touche(code));
    expect(c.etat.platterSpeed).toBe(vitesse);
    c.keyup(touche(code));
    expect(c.etat.platterSpeed).toBe(0);
  });

  it("laisse la platine immobile avec ↑ et ↓ ensemble", () => {
    const c = new Clavier(cible());
    c.keydown(touche("ArrowUp"));
    c.keydown(touche("ArrowDown"));
    expect(c.etat.platterSpeed).toBe(0);
  });

  it("gratte vers le bas sans déplacer le Crossfader", () => {
    const c = new Clavier(cible());
    c.keydown(touche("ArrowLeft"));
    c.keydown(touche("ArrowDown"));
    expect(c.etat).toMatchObject({ crossfader: -1, platterSpeed: -VITESSE_SCRATCH });
  });

  it("a une vitesse de grattage réglable", () => {
    const c = new Clavier(cible(), { vitesseScratch: 0.8 });
    c.keydown(touche("ArrowDown"));
    expect(c.etat.platterSpeed).toBe(-0.8);
  });

  it("gratte au-delà du seuil de ScratchMotion (0,15) sans faire le geste de Rewind (−1)", () => {
    expect(VITESSE_SCRATCH).toBeGreaterThan(0.15);
    expect(-VITESSE_SCRATCH).toBeGreaterThan(-1);
  });

  it("la touche Rewind l'emporte sur ↑, qui reprend au relâcher", () => {
    const c = new Clavier(cible());
    c.keydown(touche("ArrowUp"));
    c.keydown(touche("KeyR"));
    expect(c.etat.platterSpeed).toBe(-1.5);
    c.keyup(touche("KeyR"));
    expect(c.etat.platterSpeed).toBe(VITESSE_SCRATCH);
  });

  it("envoie le Turntable State dans le handler de la touche (CA-6)", () => {
    const sortie = cible();
    const c = new Clavier(sortie);
    c.keydown(touche("KeyS"));
    expect(sortie.etats).toEqual([{ ...REPOS, buttons: 2 }]);
    c.keydown(touche("ArrowUp"));
    c.keyup(touche("KeyS"));
    expect(sortie.etats).toEqual([
      { ...REPOS, buttons: 2 },
      { ...REPOS, buttons: 2, platterSpeed: VITESSE_SCRATCH },
      { ...REPOS, platterSpeed: VITESSE_SCRATCH },
    ]);
  });

  it("n'envoie rien quand l'état ne change pas : répétition de la touche, touche inconnue", () => {
    const sortie = cible();
    const c = new Clavier(sortie);
    c.keydown(touche("KeyA"));
    c.keydown(touche("KeyA", true));
    expect(c.keydown(touche("KeyQ"))).toBe(false);
    expect(sortie.etats).toHaveLength(1);
  });

  it("empêche l'action par défaut des touches qu'il lit (défilement, clic du bouton qui a le focus)", () => {
    const c = new Clavier(cible());
    const espace = touche("Space");
    const autre = touche("KeyQ");
    c.keydown(espace);
    c.keydown(autre);
    expect(espace.defaultPrevented).toBe(true);
    expect(autre.defaultPrevented).toBe(false);
  });

  it("laisse Échap à la pause : la touche n'est pas lue et n'allume aucun bouton", () => {
    const sortie = cible();
    const c = new Clavier(sortie);
    expect(c.keydown(touche("Escape"))).toBe(false);
    expect(sortie.etats).toEqual([]);
  });

  it("suit un mapping remappé : la nouvelle touche joue, l'ancienne ne fait plus rien", () => {
    let mapping = remapper(MAPPING_PAR_DEFAUT, "green", "KeyJ");
    mapping = remapper(mapping, "crossfaderGauche", "KeyS");
    const sortie = cible();
    const c = new Clavier(sortie, { mapping });
    expect(c.keydown(touche("KeyA"))).toBe(false);
    c.keydown(touche("KeyJ"));
    expect(c.etat.buttons).toBe(1);
    // Le conflit a échangé : Red est sur ←, et S tire le Crossfader à gauche.
    c.keydown(touche("KeyS"));
    expect(c.etat).toMatchObject({ buttons: 1, crossfader: -1 });
    c.keydown(touche("ArrowLeft"));
    expect(c.etat.buttons).toBe(1 | 2);
  });

  it("relâche tout quand la page perd le focus : les keyup ne viendraient pas", () => {
    const sortie = cible();
    const c = new Clavier(sortie);
    c.keydown(touche("KeyA"));
    c.keydown(touche("ArrowRight"));
    c.relacherTout();
    expect(c.etat).toEqual(REPOS);
    expect(sortie.etats.at(-1)).toEqual(REPOS);
  });

  it("se branche sur les événements de la fenêtre, et s'en débranche", () => {
    const sortie = cible();
    const c = new Clavier(sortie);
    const fenetre = new EventTarget();
    const debrancher = c.brancher(fenetre);
    fenetre.dispatchEvent(Object.assign(new Event("keydown"), { code: "KeyD", repeat: false }));
    expect(c.etat.buttons).toBe(4);
    fenetre.dispatchEvent(new Event("blur"));
    expect(c.etat.buttons).toBe(0);
    debrancher();
    fenetre.dispatchEvent(Object.assign(new Event("keydown"), { code: "KeyD", repeat: false }));
    expect(c.etat.buttons).toBe(0);
  });
});

/** Un `keydown` de fenêtre. */
function evenement(type: string, code: string, repeat = false): Event {
  return Object.assign(new Event(type, { cancelable: true }), { code, repeat });
}

describe("ecouterPause", () => {
  it("Échap demande la pause une seule fois par appui, et seul Échap", () => {
    const fenetre = new EventTarget();
    let pauses = 0;
    const arreter = ecouterPause(fenetre, () => pauses++);
    const echap = evenement("keydown", "Escape");
    fenetre.dispatchEvent(echap);
    fenetre.dispatchEvent(evenement("keydown", "Escape", true));
    fenetre.dispatchEvent(evenement("keydown", "KeyA"));
    expect(pauses).toBe(1);
    expect(echap.defaultPrevented).toBe(true);
    arreter();
    fenetre.dispatchEvent(evenement("keydown", "Escape"));
    expect(pauses).toBe(1);
  });
});

describe("ClavierInputDevice", () => {
  it("est un Input Device toujours connecté, qui lit le mapping des réglages à chaque branchement", () => {
    const fenetre = new EventTarget();
    let mapping = MAPPING_PAR_DEFAUT;
    const clavier: InputDevice = new ClavierInputDevice(fenetre, () => mapping);
    expect(clavier).toMatchObject({ type: "clavier", id: "clavier", nom: message("platines.clavier"), connecte: true });

    const sortie = cible();
    let debrancher = clavier.brancher(sortie);
    fenetre.dispatchEvent(evenement("keydown", "KeyA"));
    expect(sortie.etats.at(-1)?.buttons).toBe(1);
    debrancher();
    fenetre.dispatchEvent(evenement("keyup", "KeyA"));
    expect(sortie.etats).toHaveLength(1);

    mapping = remapper(MAPPING_PAR_DEFAUT, "green", "KeyJ");
    debrancher = clavier.brancher(sortie);
    fenetre.dispatchEvent(evenement("keydown", "KeyJ"));
    expect(sortie.etats.at(-1)?.buttons).toBe(1);
    debrancher();
  });

  it("CA-5 : une platine active fait taire le clavier, qui garde Échap", () => {
    const fenetre = new EventTarget();
    const registre = new InputDevices(new ClavierInputDevice(fenetre, () => MAPPING_PAR_DEFAUT));
    const platine: InputDevice = {
      type: "xbox",
      id: "xbox-0",
      nom: message("platines.xbox", { n: 1 }),
      connecte: true,
      surConnexion: () => () => {},
      brancher: () => () => {},
    };
    registre.ajouter(platine);
    const sortie = cible();
    registre.brancher(sortie);
    let pauses = 0;
    ecouterPause(fenetre, () => pauses++);

    fenetre.dispatchEvent(evenement("keydown", "KeyA"));
    fenetre.dispatchEvent(evenement("keydown", "Escape"));
    expect(sortie.etats).toEqual([]);
    expect(pauses).toBe(1);
  });
});

describe("platineSurFile", () => {
  it("écrit une commande Input appliquée au prochain bloc audio (at = 0)", () => {
    const file = new FileSab(FileSab.creer(8, F.MOTS_COMMANDE), 8, F.MOTS_COMMANDE);
    const c = new Clavier(platineSurFile(file));
    c.keydown(touche("KeyA"));
    c.keydown(touche("ArrowRight"));

    const mots = new Int32Array(8 * F.MOTS_COMMANDE);
    expect(file.vider(mots, 0, 8)).toBe(2);
    const vue = new DataView(mots.buffer, F.MOTS_COMMANDE * 4, F.MOTS_COMMANDE * 4);
    expect(vue.getUint32(0, true)).toBe(F.CMD_INPUT);
    expect(vue.getUint32(4, true)).toBe(1);
    expect(vue.getFloat64(8, true)).toBe(0);
    expect(vue.getFloat32(24, true)).toBe(1);
  });
});
