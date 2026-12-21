// La navigation des menus (ADR 0021) : les mêmes gestes à la platine et au clavier. Le plateau défile,
// le bouton vert valide, le rouge revient, le bleu ouvre les actions, le Crossfader règle (la
// Difficulté, un volume, un choix). Ce que fait un geste est l'affaire de l'écran (ui/gestes.ts).
//
// Pendant une Partie, rien ne passe ici : les Turntable States vont au moteur.

import type { EtatPlatine } from "../moteur/commandes";
import type { CiblePlatine } from "./input-devices";
import { type Mapping, TOUCHE_PAUSE } from "./mapping";

export type Geste =
  | { type: "defiler"; pas: 1 | -1 }
  | { type: "regler"; pas: 1 | -1 }
  | { type: "valider" }
  | { type: "retour" }
  | { type: "actions" };

const VERT = 1;
const ROUGE = 2;
const BLEU = 4;

/** Crans par tour de plateau. */
const CRANS = 12;
/** En dessous, en tours/s, le plateau dérive : il ne défile pas (le seuil de ScratchMotion). */
const SEUIL = 0.15;
/** Le temps compté au plus entre deux lectures, en ms : un onglet qui revient ne défile pas d'un coup. */
const DUREE_MAX = 100;
/** Après le branchement, en ms : ce qui est déjà tenu n'est pas un appui. */
const ARRIVEE = 100;
/** La course du Crossfader pour un cran, sur 2. */
const COURSE = 0.4;

/** Traduit les Turntable States d'une platine en gestes. Une platine n'envoie parfois que ses
 * changements : `tick`, à chaque frame, fait avancer un plateau qui tourne sans rien envoyer. */
export class NavigationPlatine implements CiblePlatine {
  private boutons = 0;
  private vitesse = 0;
  private tours = 0;
  private crossfader = 0;
  private arrivee: number;
  private instant: number;

  constructor(
    private readonly geste: (geste: Geste) => void,
    private readonly maintenant: () => number = () => performance.now(),
  ) {
    this.arrivee = this.instant = maintenant();
  }

  /** Le menu prend la platine, au dernier état connu ou à découvrir. */
  armer(etat: EtatPlatine | null = null): void {
    this.arrivee = this.instant = this.maintenant();
    this.boutons = etat?.buttons ?? 0;
    this.crossfader = etat?.crossfader ?? 0;
    this.vitesse = 0;
    this.tours = 0;
    if (etat) {
      this.arrivee -= ARRIVEE;
    }
  }

  input(etat: EtatPlatine): void {
    this.tick();
    if (this.instant - this.arrivee < ARRIVEE) {
      this.crossfader = etat.crossfader;
    } else {
      const appuis = etat.buttons & ~this.boutons;
      if (appuis & VERT) this.geste({ type: "valider" });
      if (appuis & ROUGE) this.geste({ type: "retour" });
      if (appuis & BLEU) this.geste({ type: "actions" });
      this.regler(etat.crossfader);
    }
    this.boutons = etat.buttons;
    this.vitesse = etat.platterSpeed;
  }

  /** Le temps a passé : le plateau continue à sa dernière vitesse. */
  tick(): void {
    const t = this.maintenant();
    this.defiler(Math.min(DUREE_MAX, t - this.instant));
    this.instant = t;
  }

  /** Le plateau a tourné à `vitesse` pendant `ms`. */
  private defiler(ms: number): void {
    if (Math.abs(this.vitesse) < SEUIL) {
      this.tours = 0;
      return;
    }
    this.tours += (this.vitesse * ms) / 1000;
    while (Math.abs(this.tours) >= 1 / CRANS) {
      const pas = this.tours > 0 ? 1 : -1;
      this.tours -= pas / CRANS;
      this.geste({ type: "defiler", pas });
    }
  }

  private regler(position: number): void {
    // Un epsilon : 0,4 − (−0,4) vaut un peu moins de deux crans en flottants.
    while (Math.abs(position - this.crossfader) >= COURSE - 1e-9) {
      const pas = position > this.crossfader ? 1 : -1;
      this.crossfader += pas * COURSE;
      this.geste({ type: "regler", pas });
    }
  }
}

/** La cible d'une platine pendant une Partie : le moteur, ou le menu quand la pause est ouverte. */
export class AiguillagePlatine implements CiblePlatine {
  private dernier: EtatPlatine | null = null;
  private pause = false;

  constructor(
    private readonly moteur: CiblePlatine,
    private readonly menu: NavigationPlatine,
  ) {}

  input(etat: EtatPlatine): void {
    this.dernier = { ...etat };
    (this.pause ? this.menu : this.moteur).input(etat);
  }

  /** La pause s'ouvre ou se ferme. Au retour, le moteur reçoit l'état présent : un bouton relâché
   * pendant la pause ne reste pas tenu. */
  mettreEnPause(pause: boolean): void {
    if (pause === this.pause) {
      return;
    }
    this.pause = pause;
    if (pause) {
      this.menu.armer(this.dernier);
    } else if (this.dernier) {
      this.moteur.input(this.dernier);
    }
  }
}

/** Où est le focus : un champ de texte garde ses touches. */
export type Focus = "libre" | "texte";

/** Le geste de la touche `code`, ou `null`. */
export function gesteDuClavier(code: string, mapping: Mapping, focus: Focus): Geste | null {
  switch (code) {
    case "ArrowDown":
      return { type: "defiler", pas: 1 };
    case "ArrowUp":
      return { type: "defiler", pas: -1 };
    case TOUCHE_PAUSE:
      return { type: "retour" };
  }
  if (focus === "texte") {
    return null;
  }
  switch (code) {
    case "ArrowRight":
      return { type: "regler", pas: 1 };
    case "ArrowLeft":
      return { type: "regler", pas: -1 };
    case "Enter":
    case "NumpadEnter":
    case mapping.green:
      return { type: "valider" };
    case mapping.red:
      return { type: "retour" };
    case mapping.blue:
      return { type: "actions" };
    default:
      return null;
  }
}
