// Les Input Devices du navigateur (PRD M15, ticket 0 ; ADR 0018 amendé) : clavier, platine Xbox 360
// (API Gamepad, #323), platine Wii (WebHID, #324), demain MIDI. Chacun pousse lui-même ses Turntable
// States complets sur la CiblePlatine, depuis sa propre boucle (événement ou rAF) ; on ne les fusionne
// pas : le registre `InputDevices` ne branche que l'Input Device actif.
//
// L'actif est celui choisi dans les Réglages s'il est connecté ; sans choix, ou si l'appareil choisi
// est absent, la première platine connectée, sinon le clavier. Le clavier garde toujours Échap et la
// navigation des menus, hors de ce registre (clavier.ts : `ecouterPause`).
//
// Tout envoi part du thread principal : la file des commandes du moteur est SPSC.

import type { Message } from "../i18n/message";
import type { EtatPlatine } from "../moteur/commandes";

/** Ce qui reçoit les Turntable States d'un Input Device : le moteur. */
export interface CiblePlatine {
  input(etat: EtatPlatine): void;
}

/** Le Turntable State au repos : aucun bouton, plateau immobile, Crossfader et dial au centre. */
export const REPOS: Readonly<EtatPlatine> = Object.freeze({ buttons: 0, platterSpeed: 0, crossfader: 0, effectsDial: 0 });

export type TypeInputDevice = "clavier" | "xbox" | "wii" | "midi";

/** La lumière d'Euphoria d'une platine : allumée avec au moins un segment, clignotante pendant
 * l'Euphoria. */
export type EtatLumiere = "eteinte" | "allumee" | "clignotante";

/** La lumière d'Euphoria que demande l'état du Judge : clignotante pendant l'Euphoria, allumée avec
 * au moins un segment, sinon éteinte. */
export function lumiereEuphoria(etat: { euphoriaSegments: number; euphoriaActive: boolean } | null): EtatLumiere {
  if (etat?.euphoriaActive) {
    return "clignotante";
  }
  return (etat?.euphoriaSegments ?? 0) > 0 ? "allumee" : "eteinte";
}

/** La lumière d'Euphoria pendant une Partie : suit l'état du Judge sur l'Input Device actif, ne le
 * prévient qu'aux changements, et éteint celui qu'on quitte. */
export class LumiereEuphoria {
  private appareil: InputDevice | null = null;
  private etat: EtatLumiere = "eteinte";

  maj(appareil: InputDevice, judge: { euphoriaSegments: number; euphoriaActive: boolean } | null): void {
    const etat = lumiereEuphoria(judge);
    if (appareil !== this.appareil) {
      this.eteindre();
      this.appareil = appareil;
    } else if (etat === this.etat) {
      return;
    }
    this.etat = etat;
    if (etat !== "eteinte") {
      appareil.eclairer?.(etat);
    }
  }

  /** Éteint la lumière de l'appareil éclairé, à la fin de la Partie. */
  eteindre(): void {
    if (this.appareil !== null && this.etat !== "eteinte") {
      this.appareil.eclairer?.("eteinte");
    }
    this.appareil = null;
    this.etat = "eteinte";
  }
}

/** Une étape de la calibration guidée d'un type d'Input Device (PRD M15, ticket 4). */
export interface EtapeCalibration {
  readonly id: string;
  readonly titre: Message;
  /** Ce que le joueur doit faire. */
  readonly consigne: Message;
}

/** Une mesure en cours : l'appareil lit ce qu'il reçoit, étape par étape, jusqu'à `arreter`. */
export interface MesureCalibration<C> {
  /** Commence l'étape `id` : la mesure de cette étape repart de zéro. */
  commencer(id: string): void;
  /** Ce que la mesure voit de l'étape en cours, pour que le joueur sache que l'appareil répond. */
  apercu(): Message;
  /** Finit l'étape en cours ; un message si sa mesure ne suffit pas, et l'étape est à refaire. */
  finir(): Message | null;
  /** La calibration, une fois chaque étape finie sans message. */
  resultat(): C;
  /** Arrête de lire l'appareil et libère la mesure. */
  arreter(): void;
}

/** La capacité calibration d'un Input Device : ses étapes, et l'objet de calibration typé qu'elles
 * produisent. */
export interface Calibrable<C = unknown> {
  readonly etapes: readonly EtapeCalibration[];
  /** Une mesure neuve, sur l'appareil déjà ouvert. */
  mesurer(): MesureCalibration<C>;
  /** Une calibration, en une ligne pour le joueur. */
  decrire(calibration: C): Message;
}

export interface InputDevice {
  readonly type: TypeInputDevice;
  /** Unique dans le registre, stable d'une page à l'autre : c'est lui que les Réglages gardent. */
  readonly id: string;
  /** Le nom affiché dans les Réglages. */
  readonly nom: Message;
  readonly connecte: boolean;
  /** Appelle `abonne` à chaque connexion ou déconnexion ; renvoie de quoi se désabonner. */
  surConnexion(abonne: (connecte: boolean) => void): () => void;
  /** Pousse les Turntable States sur `cible` jusqu'au débranchement. */
  brancher(cible: CiblePlatine): () => void;
  /** Capacité facultative : la lumière d'Euphoria. */
  eclairer?(etat: EtatLumiere): void;
  /** Capacité facultative : une ligne de mesures pour l'overlay de debug (latence, cadence). */
  mesures?(): string;
  /** Capacité facultative : la calibration (#325). */
  readonly calibration?: Calibrable;
}

/** Ce qu'une source de découverte (API Gamepad, `navigator.hid`, demain Web MIDI) peut faire du
 * registre. */
export interface DecouverteInputDevices {
  ajouter(appareil: InputDevice): void;
  retirer(id: string): void;
}

/** Une source de découverte : elle ajoute ses appareils au registre et renvoie de quoi s'arrêter. */
export type SourceInputDevices = (registre: DecouverteInputDevices) => () => void;

export class InputDevices implements DecouverteInputDevices {
  private readonly liste: { appareil: InputDevice; desabonner: () => void }[] = [];
  private readonly abonnes = new Set<() => void>();
  private choix_: string | null = null;
  private cible: CiblePlatine | null = null;
  private sansClavier = false;
  private branche: { appareil: InputDevice; debrancher: () => void } | null = null;

  constructor(private readonly clavier: InputDevice) {
    this.ajouter(clavier);
  }

  /** Les appareils connus, le clavier d'abord. */
  get appareils(): readonly InputDevice[] {
    return this.liste.map((e) => e.appareil);
  }

  /** L'id choisi dans les Réglages ; `null` : automatique. */
  get choix(): string | null {
    return this.choix_;
  }

  /** L'Input Device actif. */
  get actif(): InputDevice {
    const connectes = this.appareils.filter((a) => a.connecte);
    return (
      connectes.find((a) => a.id === this.choix_) ?? connectes.find((a) => a.type !== "clavier") ?? this.clavier
    );
  }

  ajouter(appareil: InputDevice): void {
    if (this.liste.some((e) => e.appareil.id === appareil.id)) {
      return;
    }
    const desabonner = appareil.surConnexion(() => this.changer());
    this.liste.push({ appareil, desabonner });
    this.changer();
  }

  retirer(id: string): void {
    const i = this.liste.findIndex((e) => e.appareil.id === id);
    if (i < 0 || this.liste[i].appareil === this.clavier) {
      return;
    }
    this.liste[i].desabonner();
    this.liste.splice(i, 1);
    this.changer();
  }

  /** Branche une source de découverte ; renvoie de quoi l'arrêter. */
  ajouterSource(source: SourceInputDevices): () => void {
    return source(this);
  }

  /** L'appareil choisi dans les Réglages ; `null` : automatique. */
  choisir(id: string | null): void {
    if (id !== this.choix_) {
      this.choix_ = id;
      this.changer();
    }
  }

  /** Branche l'actif sur `cible`, et le suivant à chaque changement d'actif, jusqu'au
   * débranchement. `sansClavier` : dans les menus, le clavier garde ses touches (ui/gestes.ts). */
  brancher(cible: CiblePlatine, options: { sansClavier?: boolean } = {}): () => void {
    this.debrancherActif();
    this.cible = cible;
    this.sansClavier = options.sansClavier ?? false;
    this.rebrancher();
    return () => {
      if (this.cible === cible) {
        this.debrancherActif();
        this.cible = null;
      }
    };
  }

  /** Appelle `abonne` après chaque changement (appareils, connexions, choix) ; renvoie de quoi se
   * désabonner. */
  abonner(abonne: () => void): () => void {
    this.abonnes.add(abonne);
    return () => void this.abonnes.delete(abonne);
  }

  private changer(): void {
    this.rebrancher();
    for (const abonne of this.abonnes) {
      abonne();
    }
  }

  private rebrancher(): void {
    const cible = this.cible;
    if (cible === null) {
      return;
    }
    const actif = this.actif;
    if (this.branche?.appareil === actif) {
      return;
    }
    const remplace = this.branche !== null;
    this.debrancherActif();
    // L'ancien appareil ne laisse rien d'appuyé : chaque Turntable State est complet.
    if (remplace) {
      cible.input({ ...REPOS });
    }
    if (actif === this.clavier && this.sansClavier) {
      return;
    }
    this.branche = { appareil: actif, debrancher: actif.brancher(cible) };
  }

  private debrancherActif(): void {
    this.branche?.debrancher();
    this.branche = null;
  }
}
