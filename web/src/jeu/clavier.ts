// Le clavier, Input Device de la Partie (PRD M14, ticket 4) : par défaut le mapping de M7b
// (KeyboardTurntable, Unity), remappable dans les réglages (PRD M16, ticket 4 : mapping.ts). Les
// touches se lisent par leur position physique (`code`), comme l'Input System : A, S et D sont les
// boutons de Lane quelle que soit la disposition du clavier. Échap, la pause, reste fixe.
//
// Le clavier est un Input Device comme les autres (PRD M15, ticket 0 : `ClavierInputDevice`). Il ne
// pilote la Partie que s'il est l'Input Device actif, mais Échap (`ecouterPause`) et la navigation
// des menus lui restent toujours.
//
// Le Turntable State part dans le handler de la touche, tout de suite, avec une commande appliquée au
// prochain bloc audio (`at` = 0) : attendre la frame suivante ajouterait jusqu'à 16 ms de gigue, pour
// une fenêtre Perfect de 50 ms (CA-6). Les platines de M15 reprennent la même cible.

import { message } from "../i18n/message";
import { encodeur, type EtatPlatine } from "../moteur/commandes";
import type { FileSab } from "../temps-reel/file";
import { type CiblePlatine, type InputDevice, REPOS } from "./input-devices";
import { ACTIONS, type Action, MAPPING_PAR_DEFAUT, type Mapping, TOUCHE_PAUSE } from "./mapping";

export type { CiblePlatine } from "./input-devices";

/** Vitesse de ↑ / ↓, en tours/s (KeyboardTurntable.DefaultScratchSpeed) : le Deck tourne à vitesse
 * normale, au-delà du seuil de ScratchMotion (0,15) et loin du geste de Rewind (−1). */
export const VITESSE_SCRATCH = 0.4;

/** Vitesse de la touche Rewind, en tours/s : sous le seuil du geste (−1), que le moteur reconnaît au
 * bout de 100 ms, comme à la platine. */
export const VITESSE_REWIND = -1.5;

/** Bits des boutons du Turntable State (EtatPlatine). */
const BOUTONS: Partial<Record<Action, number>> = { green: 1, red: 2, blue: 4, euphoria: 8 };

/** Ce que le Clavier lit d'un `KeyboardEvent`. */
export interface Touche {
  readonly code: string;
  readonly repeat: boolean;
  preventDefault(): void;
}

export interface OptionsClavier {
  /** Platter Speed de ↑ / ↓, en tours/s. */
  vitesseScratch?: number;
  /** Le mapping des réglages ; celui de M7b par défaut. */
  mapping?: Mapping;
}

export class Clavier {
  /** Les actions dont la touche est appuyée. */
  private readonly appuyees = new Set<Action>();
  /** L'action de chaque touche lue. */
  private readonly actions: ReadonlyMap<string, Action>;
  private readonly vitesse: number;
  private etat_: EtatPlatine = { ...REPOS };

  constructor(
    private readonly cible: CiblePlatine,
    options: OptionsClavier = {},
  ) {
    this.vitesse = options.vitesseScratch ?? VITESSE_SCRATCH;
    const mapping = options.mapping ?? MAPPING_PAR_DEFAUT;
    this.actions = new Map(ACTIONS.map((a) => [mapping[a], a]));
  }

  /** Le dernier Turntable State. */
  get etat(): EtatPlatine {
    return this.etat_;
  }

  /** Renvoie `true` si la touche est lue par le Clavier ; Échap ne l'est pas (`ecouterPause`). */
  keydown(e: Touche): boolean {
    const action = this.actions.get(e.code);
    if (action === undefined) {
      return false;
    }
    e.preventDefault();
    this.appuyees.add(action);
    this.publier();
    return true;
  }

  keyup(e: Touche): boolean {
    const action = this.actions.get(e.code);
    if (action === undefined) {
      return false;
    }
    e.preventDefault();
    this.appuyees.delete(action);
    this.publier();
    return true;
  }

  /** Relâche toutes les touches : la page a perdu le focus, leurs keyup ne viendront pas. */
  relacherTout(): void {
    this.appuyees.clear();
    this.publier();
  }

  /** Écoute `keydown`, `keyup` et `blur` sur `fenetre` ; renvoie de quoi s'en débrancher. */
  brancher(fenetre: EventTarget): () => void {
    const bas = (e: Event) => void this.keydown(e as KeyboardEvent);
    const haut = (e: Event) => void this.keyup(e as KeyboardEvent);
    const perdu = () => this.relacherTout();
    fenetre.addEventListener("keydown", bas);
    fenetre.addEventListener("keyup", haut);
    fenetre.addEventListener("blur", perdu);
    return () => {
      fenetre.removeEventListener("keydown", bas);
      fenetre.removeEventListener("keyup", haut);
      fenetre.removeEventListener("blur", perdu);
    };
  }

  /** Recalcule le Turntable State et l'envoie s'il a changé. */
  private publier(): void {
    const a = (action: Action) => (this.appuyees.has(action) ? 1 : 0);
    let buttons = 0;
    for (const action of ACTIONS) {
      buttons |= a(action) * (BOUTONS[action] ?? 0);
    }
    const etat: EtatPlatine = {
      buttons,
      // Tenue, la touche Rewind l'emporte sur ↑ et ↓.
      platterSpeed: a("rewind") ? VITESSE_REWIND : (a("scratchAvant") - a("scratchArriere")) * this.vitesse,
      crossfader: a("crossfaderDroite") - a("crossfaderGauche"),
      effectsDial: 0,
    };
    const e = this.etat_;
    if (
      etat.buttons === e.buttons &&
      etat.platterSpeed === e.platterSpeed &&
      etat.crossfader === e.crossfader
    ) {
      return;
    }
    this.etat_ = etat;
    this.cible.input(etat);
  }
}

/** Échap demande la pause, une fois par appui, que le clavier soit l'Input Device actif ou non ;
 * renvoie de quoi s'en débrancher. */
export function ecouterPause(fenetre: EventTarget, surPause: () => void): () => void {
  const bas = (e: Event) => {
    const touche = e as KeyboardEvent;
    if (touche.code === TOUCHE_PAUSE) {
      touche.preventDefault();
      if (!touche.repeat) {
        surPause();
      }
    }
  };
  fenetre.addEventListener("keydown", bas);
  return () => fenetre.removeEventListener("keydown", bas);
}

/** Le clavier, Input Device toujours connecté. Chaque branchement lit le mapping des réglages. */
export class ClavierInputDevice implements InputDevice {
  readonly type = "clavier";
  readonly id = "clavier";
  readonly nom = message("platines.clavier");
  readonly connecte = true;

  constructor(
    private readonly fenetre: EventTarget,
    private readonly mapping: () => Mapping,
    private readonly options: Omit<OptionsClavier, "mapping"> = {},
  ) {}

  surConnexion(): () => void {
    return () => {};
  }

  brancher(cible: CiblePlatine): () => void {
    return new Clavier(cible, { ...this.options, mapping: this.mapping() }).brancher(this.fenetre);
  }
}

/** Une cible qui écrit chaque Turntable State dans la file des commandes du moteur, appliqué au
 * prochain bloc audio (`at` = 0). Un message refusé, file pleine, est perdu : le suivant porte
 * l'état complet. */
export function platineSurFile(file: FileSab): CiblePlatine {
  const cmd = encodeur();
  return { input: (etat) => void file.ecrire(cmd.input(0, etat), 0) };
}
