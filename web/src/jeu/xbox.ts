// La platine Xbox 360 par l'API Gamepad (PRD M15, ticket 1 ; ADR 0018 amendé). Windows la
// voit comme une manette XInput de sous-type 23, que l'API Gamepad ne montre pas : son `id` est celui
// d'une manette Xbox 360. Le joueur déclare donc dans les Réglages que « la manette n°N est une
// platine ».
//
// Mapping (PlasticBand, Docs/Instruments/Turntable/Xbox 360.md) :
// - plateau gauche sur le stick gauche X, plateau droit sur le stick gauche Y, dans ±64 sur ±32768,
//   positifs dans le sens horaire ; une seule platine est montée, l'autre axe reste à 0 ;
// - Green, Red, Blue sur A, B, X ; Euphoria sur Y ;
// - molette d'effets sur le stick droit X, qui boucle ; Crossfader sur le stick droit Y, inversé (la
//   gauche est positive).
// Le mapping standard de Chrome inverse les axes Y et ramène chaque int16 dans [−1 ; 1] : on retrouve
// la valeur brute de XInput avant de la normaliser.
//
// La calibration (PRD M15, ticket 4) est en TS : le facteur entre l'axe du plateau (±64) et les tours/s,
// mesuré sur 5 tours guidés, les bornes du Crossfader sur le stick droit, et la zone morte du plateau
// au repos. La platine la relit à chaque frame : une nouvelle calibration s'applique à chaud.

import { message, type Message } from "../i18n/message";
import type { EtatPlatine } from "../moteur/commandes";
import {
  type Calibrable,
  type CiblePlatine,
  type DecouverteInputDevices,
  type EtatLumiere,
  type InputDevice,
  type MesureCalibration,
  REPOS,
  type SourceInputDevices,
} from "./input-devices";
import { MesureFrames } from "./mesure-frames";

/** Platter Speed, en tours/s, par unité brute du plateau (dans ±64). Valeur par défaut, que la
 * calibration remplace : ±64 donne ±2 tours/s. */
export const FACTEUR_PLATEAU = 1 / 32;

/** La calibration d'une platine Xbox 360, gardée dans le Réglage `calibrations`. */
export interface CalibrationXbox {
  /** Platter Speed, en tours/s, par unité brute du plateau (dans ±64). */
  facteur: number;
  /** Bornes du Crossfader, en valeur brute du stick droit Y redressé : elles donnent −1 et +1. */
  crossfaderMin: number;
  crossfaderMax: number;
  /** Au plus ce nombre d'unités brutes, le plateau est immobile. */
  zoneMorte: number;
}

/** Sans calibration : le facteur par défaut, tout l'axe du Crossfader, pas de zone morte. Le mapping
 * est alors celui de l'ADR 0018. */
export const CALIBRATION_XBOX_PAR_DEFAUT: Readonly<CalibrationXbox> = Object.freeze({
  facteur: FACTEUR_PLATEAU,
  crossfaderMin: -32768,
  crossfaderMax: 32768,
  zoneMorte: 0,
});

/** Le plus grand écart du plateau au repos qu'on accepte comme zone morte. */
const ZONE_MORTE_MAX = 16;

const fini = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Une calibration Xbox gardée, relue ; `null` si elle n'en est pas une. */
export function calibrationXboxLue(brut: unknown): CalibrationXbox | null {
  if (typeof brut !== "object" || brut === null) {
    return null;
  }
  const { facteur, crossfaderMin, crossfaderMax, zoneMorte } = brut as Record<string, unknown>;
  if (
    !fini(facteur) ||
    facteur <= 0 ||
    !fini(crossfaderMin) ||
    !fini(crossfaderMax) ||
    crossfaderMin < -32768 ||
    crossfaderMax > 32768 ||
    crossfaderMin >= crossfaderMax ||
    !fini(zoneMorte) ||
    zoneMorte < 0 ||
    zoneMorte > 64
  ) {
    return null;
  }
  return { facteur, crossfaderMin, crossfaderMax, zoneMorte };
}

/** « −29000 » : un entier signé, avec le signe moins typographique. */
const signe = (n: number) => (n < 0 ? `−${-n}` : String(n));

const FACTEUR: Intl.NumberFormatOptions = { minimumFractionDigits: 4, maximumFractionDigits: 4, useGrouping: false };

/** Une calibration Xbox, en une ligne. */
export function decrireCalibrationXbox(c: CalibrationXbox): Message {
  return message("platines.decrire.xbox", {
    facteur: { nombre: c.facteur, format: FACTEUR },
    min: signe(c.crossfaderMin),
    max: signe(c.crossfaderMax),
    zone: String(c.zoneMorte),
  });
}

/** Ce que la platine lit d'un `Gamepad`. */
export interface ManetteLue {
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean }[];
}

/** Indices du mapping standard. */
const AXE_LX = 0;
const AXE_LY = 1;
const AXE_RX = 2;
const AXE_RY = 3;
/** Green (A), Red (B), Blue (X), Euphoria (Y) : bits 1, 2, 4, 8 du Turntable State. */
const BOUTONS = [0, 1, 2, 3] as const;

/** La valeur XInput brute (int16) d'un axe du mapping standard. */
function brut(axes: readonly number[], i: number): number {
  const a = axes[i] ?? 0;
  return Math.max(-32768, Math.min(32767, Math.round(((a + 1) * 65535) / 2 - 32768)));
}

/** Le plateau (les deux sticks gauches réunis, + dans le sens horaire) et le Crossfader (stick droit
 * Y redressé), en valeurs brutes. */
function lecture(axes: readonly number[]): { plateau: number; crossfader: number } {
  return { plateau: brut(axes, AXE_LX) - brut(axes, AXE_LY), crossfader: brut(axes, AXE_RY) };
}

/** Le Turntable State d'une platine Xbox 360, normalisé par sa calibration. */
export function etatDeManette(manette: ManetteLue, calibration: CalibrationXbox = CALIBRATION_XBOX_PAR_DEFAUT): EtatPlatine {
  const { axes, buttons } = manette;
  let boutons = 0;
  for (let bit = 0; bit < BOUTONS.length; bit++) {
    if (buttons[BOUTONS[bit]]?.pressed) {
      boutons |= 1 << bit;
    }
  }
  const { facteur, crossfaderMin: min, crossfaderMax: max, zoneMorte } = calibration;
  const lu = lecture(axes);
  const plateau = Math.abs(lu.plateau) <= zoneMorte ? 0 : lu.plateau;
  const crossfader = Math.max(-1, Math.min(1, (2 * lu.crossfader - (min + max)) / (max - min)));
  return {
    buttons: boutons,
    platterSpeed: plateau * facteur,
    crossfader: crossfader === 0 ? 0 : crossfader,
    effectsDial: (brut(axes, AXE_RX) & 0xffff) / 65536,
  };
}

/** Le `GamepadHapticActuator` de Chrome : `dual-rumble`, dont le moteur droit (`weakMagnitude`)
 * allume la lumière d'Euphoria de la platine (dès 0x1F00 sur 0xFFFF). */
export interface Vibreur {
  playEffect(
    type: "dual-rumble",
    params: { duration: number; strongMagnitude: number; weakMagnitude: number },
  ): Promise<unknown>;
  reset(): Promise<unknown>;
}

/** Ce que la platine lit d'un `Gamepad` de `navigator.getGamepads()`. */
export interface Manette extends ManetteLue {
  readonly index: number;
  readonly id: string;
  /** L'instant du dernier échantillon, sur l'horloge de `performance.now()`. */
  readonly timestamp: number;
  readonly vibrationActuator?: Vibreur | null;
}

/** Ce que la platine demande au navigateur : l'API Gamepad, les frames et une minuterie. */
export interface NavigateurGamepad {
  /** Reçoit `gamepadconnected` et `gamepaddisconnected`. */
  readonly fenetre: EventTarget;
  getGamepads(): readonly (Manette | null)[];
  maintenant(): number;
  frame(rappel: () => void): number;
  annulerFrame(h: number): void;
  minuterie(rappel: () => void, ms: number): number;
  arreterMinuterie(h: number): void;
}

/** Le navigateur de la page. */
export function navigateurGamepad(): NavigateurGamepad {
  return {
    fenetre: window,
    getGamepads: () => (navigator.getGamepads?.() ?? []) as unknown as readonly (Manette | null)[],
    maintenant: () => performance.now(),
    frame: (rappel) => requestAnimationFrame(rappel),
    annulerFrame: (h) => cancelAnimationFrame(h),
    minuterie: (rappel, ms) => window.setInterval(rappel, ms),
    arreterMinuterie: (h) => window.clearInterval(h),
  };
}

/** Échantillons gardés pour la mesure de latence : quelques secondes à 125 Hz. */
const FENETRE_MESURE = 600;
/** Durée de chaque effet de la lumière allumée, rafraîchi deux fois plus souvent (Chrome plafonne un
 * effet à 5 s). */
const DUREE_ALLUMEE_MS = 1_000;
/** Demi-période du clignotement, en ms. */
const DEMI_CLIGNOTEMENT_MS = 250;

const memeEtat = (a: EtatPlatine, b: EtatPlatine) =>
  a.buttons === b.buttons &&
  a.platterSpeed === b.platterSpeed &&
  a.crossfader === b.crossfader &&
  a.effectsDial === b.effectsDial;

const unDecimale = (ms: number) => ms.toFixed(1).replace(".", ",");

/** La manette n°`index + 1`, déclarée platine Xbox 360 dans les Réglages. */
export class PlatineXbox implements InputDevice {
  readonly type = "xbox";
  readonly id: string;
  readonly nom: Message;
  private connecte_: boolean;
  private readonly abonnes = new Set<(connecte: boolean) => void>();
  private readonly ages = new MesureFrames(FENETRE_MESURE);
  private readonly intervalles = new MesureFrames(FENETRE_MESURE);
  private dernierTimestamp: number | null = null;
  private lumiere: EtatLumiere = "eteinte";
  private minuterieLumiere: number | null = null;
  private allumee = false;

  /** La calibration guidée : repos, Crossfader, 5 tours. */
  readonly calibration: Calibrable<CalibrationXbox>;

  /** `calibration` : celle des Réglages, relue à chaque frame. */
  constructor(
    readonly index: number,
    private readonly nav: NavigateurGamepad,
    private readonly calibrationLue: () => CalibrationXbox = () => CALIBRATION_XBOX_PAR_DEFAUT,
  ) {
    this.id = `xbox:${index}`;
    this.nom = message("platines.xbox", { n: index + 1 });
    this.connecte_ = nav.getGamepads()[index] != null;
    this.calibration = {
      etapes: ETAPES_XBOX,
      mesurer: () => new MesureXbox(nav, index),
      decrire: decrireCalibrationXbox,
    };
  }

  get connecte(): boolean {
    return this.connecte_;
  }

  /** La découverte a vu la manette se connecter ou se déconnecter. */
  connecter(connecte: boolean): void {
    if (connecte === this.connecte_) {
      return;
    }
    this.connecte_ = connecte;
    for (const abonne of this.abonnes) {
      abonne(connecte);
    }
  }

  surConnexion(abonne: (connecte: boolean) => void): () => void {
    this.abonnes.add(abonne);
    return () => void this.abonnes.delete(abonne);
  }

  /** Lit la manette à chaque frame, depuis le thread principal, et n'envoie que les changements. */
  brancher(cible: CiblePlatine): () => void {
    let envoye: EtatPlatine = { ...REPOS };
    let h = 0;
    const lire = () => {
      h = this.nav.frame(lire);
      const manette = this.nav.getGamepads()[this.index];
      if (!manette) {
        return;
      }
      this.mesurer(manette.timestamp);
      const etat = etatDeManette(manette, this.calibrationLue());
      if (!memeEtat(etat, envoye)) {
        envoye = etat;
        cible.input(etat);
      }
    };
    h = this.nav.frame(lire);
    return () => this.nav.annulerFrame(h);
  }

  /** L'âge des échantillons et la cadence réelle de leurs mises à jour, pour l'overlay de debug. */
  mesures(): string {
    if (this.ages.frames === 0) {
      return "Xbox : aucun échantillon";
    }
    const age = (p: number) => unDecimale(this.ages.centile(p));
    const cadence = this.intervalles.frames === 0 ? "–" : String(Math.round(1_000 / this.intervalles.centile(0.5)));
    return `Xbox : âge p50 ${age(0.5)} ms · p99 ${age(0.99)} ms · ${cadence} Hz`;
  }

  /** La lumière d'Euphoria, par le moteur droit ; sans `vibrationActuator`, rien. */
  eclairer(etat: EtatLumiere): void {
    if (etat === this.lumiere) {
      return;
    }
    this.lumiere = etat;
    if (this.minuterieLumiere !== null) {
      this.nav.arreterMinuterie(this.minuterieLumiere);
      this.minuterieLumiere = null;
    }
    if (etat === "eteinte") {
      this.vibrer(null);
    } else if (etat === "allumee") {
      this.vibrer(DUREE_ALLUMEE_MS);
      this.minuterieLumiere = this.nav.minuterie(() => this.vibrer(DUREE_ALLUMEE_MS), DUREE_ALLUMEE_MS / 2);
    } else {
      this.allumee = true;
      this.vibrer(DEMI_CLIGNOTEMENT_MS);
      this.minuterieLumiere = this.nav.minuterie(() => {
        this.allumee = !this.allumee;
        this.vibrer(this.allumee ? DEMI_CLIGNOTEMENT_MS : null);
      }, DEMI_CLIGNOTEMENT_MS);
    }
  }

  private mesurer(timestamp: number): void {
    if (timestamp === this.dernierTimestamp) {
      return;
    }
    if (this.dernierTimestamp !== null) {
      this.intervalles.ajouter(timestamp - this.dernierTimestamp);
    }
    this.dernierTimestamp = timestamp;
    this.ages.ajouter(this.nav.maintenant() - timestamp);
  }

  /** Allume le moteur droit pour `duree` ms, ou l'arrête (`null`) ; une API absente ou qui refuse
   * est ignorée. */
  private vibrer(duree: number | null): void {
    try {
      const vibreur = this.nav.getGamepads()[this.index]?.vibrationActuator;
      if (!vibreur) {
        return;
      }
      const effet =
        duree === null
          ? vibreur.reset()
          : vibreur.playEffect("dual-rumble", { duration: duree, strongMagnitude: 0, weakMagnitude: 1 });
      effet?.catch?.(() => {});
    } catch {
      // Lumière au mieux : abandonnée sans bruit.
    }
  }
}

/** Une manette connectée, telle que les Réglages la montrent. */
export interface ManetteConnectee {
  index: number;
  id: string;
  /** Déclarée platine par le joueur. */
  platine: boolean;
}

/** La découverte des platines Xbox 360 par l'API Gamepad : une platine par manette déclarée dans les
 * Réglages, connectée ou non ; `gamepadconnected` et `gamepaddisconnected` la suivent. */
export class DecouverteXbox {
  private declarees: readonly number[];
  private readonly platines = new Map<number, PlatineXbox>();
  private registre: DecouverteInputDevices | null = null;

  constructor(
    private readonly nav: NavigateurGamepad,
    declarees: readonly number[],
    private readonly calibration: () => CalibrationXbox = () => CALIBRATION_XBOX_PAR_DEFAUT,
  ) {
    this.declarees = [...declarees];
  }

  /** La source du registre des Input Devices. */
  readonly source: SourceInputDevices = (registre) => {
    this.registre = registre;
    const suivre = (e: Event) => {
      const index = (e as GamepadEvent).gamepad?.index;
      if (index !== undefined) {
        this.platines.get(index)?.connecter(e.type === "gamepadconnected");
      }
    };
    this.nav.fenetre.addEventListener("gamepadconnected", suivre);
    this.nav.fenetre.addEventListener("gamepaddisconnected", suivre);
    this.synchroniser();
    return () => {
      this.nav.fenetre.removeEventListener("gamepadconnected", suivre);
      this.nav.fenetre.removeEventListener("gamepaddisconnected", suivre);
      this.registre = null;
    };
  };

  /** Les manettes déclarées platines, par leur index (`Gamepad.index`). */
  declarer(indices: readonly number[]): void {
    this.declarees = [...indices];
    this.synchroniser();
  }

  /** Les manettes connectées, déclarées ou non. */
  manettes(): ManetteConnectee[] {
    return this.nav
      .getGamepads()
      .filter((m): m is Manette => m != null)
      .map((m) => ({ index: m.index, id: m.id, platine: this.declarees.includes(m.index) }));
  }

  private synchroniser(): void {
    const registre = this.registre;
    if (registre === null) {
      return;
    }
    for (const [index, platine] of this.platines) {
      if (!this.declarees.includes(index)) {
        platine.eclairer("eteinte");
        this.platines.delete(index);
        registre.retirer(platine.id);
      }
    }
    for (const index of this.declarees) {
      if (!this.platines.has(index)) {
        const platine = new PlatineXbox(index, this.nav, this.calibration);
        this.platines.set(index, platine);
        registre.ajouter(platine);
      }
    }
  }
}

/** Le nombre de tours guidés, comme `rro-cli wii-calibrate`. */
export const TOURS_CALIBRATION = 5;

const ETAPES_XBOX = [
  {
    id: "repos",
    titre: message("platines.repos.titre"),
    consigne: message("platines.repos.consigne"),
  },
  {
    id: "crossfader",
    titre: message("platines.crossfader.titre"),
    consigne: message("platines.crossfader.consigne"),
  },
  {
    id: "tours",
    titre: message("platines.tours.titre", { n: TOURS_CALIBRATION }),
    consigne: message("platines.tours.consigne", { n: TOURS_CALIBRATION }),
  },
] as const;

/** Moins que cette course, le Crossfader n'a pas bougé d'un bout à l'autre. */
const COURSE_CROSSFADER_MIN = 16384;
/** Moins que ces unités·s cumulées, le plateau n'a pas tourné (5 tours en font environ 160). */
const PLATEAU_MIN = 10;

/** La mesure de la calibration Xbox : la manette lue à chaque frame, un échantillon par horodatage. */
class MesureXbox implements MesureCalibration<CalibrationXbox> {
  private readonly calibration: CalibrationXbox = { ...CALIBRATION_XBOX_PAR_DEFAUT };
  private etape = "";
  private h: number | null = null;
  private dernier: number | null = null;
  private echantillons = 0;
  private ecart = 0;
  private min = Infinity;
  private max = -Infinity;
  /** Le plateau intégré sur le temps, en unités·s. */
  private cumul = 0;

  constructor(
    private readonly nav: NavigateurGamepad,
    private readonly index: number,
  ) {}

  commencer(id: string): void {
    this.etape = id;
    this.dernier = null;
    this.echantillons = 0;
    this.ecart = 0;
    this.min = Infinity;
    this.max = -Infinity;
    this.cumul = 0;
    this.h ??= this.nav.frame(this.lire);
  }

  apercu(): Message {
    if (this.echantillons === 0) {
      return message("platines.apercu.attente");
    }
    switch (this.etape) {
      case "repos":
        return message("platines.apercu.repos", { ecart: String(this.ecart) });
      case "crossfader":
        return message("platines.apercu.crossfader", { min: signe(this.min), max: signe(this.max) });
      default:
        return message("platines.apercu.unites", { n: String(Math.round(Math.abs(this.cumul))) });
    }
  }

  finir(): Message | null {
    const etape = this.etape;
    this.etape = "";
    if (this.echantillons === 0) {
      return message("platines.erreur.muette");
    }
    if (etape === "repos") {
      if (this.ecart > ZONE_MORTE_MAX) {
        return message("platines.erreur.plateauBouge");
      }
      this.calibration.zoneMorte = this.ecart;
    } else if (etape === "crossfader") {
      if (this.max - this.min < COURSE_CROSSFADER_MIN) {
        return message("platines.erreur.course");
      }
      this.calibration.crossfaderMin = this.min;
      this.calibration.crossfaderMax = this.max;
    } else {
      if (Math.abs(this.cumul) < PLATEAU_MIN) {
        return message("platines.erreur.pasTourne", { n: TOURS_CALIBRATION });
      }
      this.calibration.facteur = TOURS_CALIBRATION / Math.abs(this.cumul);
    }
    return null;
  }

  resultat(): CalibrationXbox {
    return { ...this.calibration };
  }

  arreter(): void {
    if (this.h !== null) {
      this.nav.annulerFrame(this.h);
      this.h = null;
    }
    this.etape = "";
  }

  private readonly lire = () => {
    this.h = this.nav.frame(this.lire);
    const manette = this.nav.getGamepads()[this.index];
    if (!manette || this.etape === "" || manette.timestamp === this.dernier) {
      return;
    }
    const { plateau, crossfader } = lecture(manette.axes);
    this.echantillons++;
    this.ecart = Math.max(this.ecart, Math.abs(plateau));
    this.min = Math.min(this.min, crossfader);
    this.max = Math.max(this.max, crossfader);
    if (this.dernier !== null && Math.abs(plateau) > this.calibration.zoneMorte) {
      // Le plateau donne une vitesse : sa somme sur le temps compte les tours.
      this.cumul += (plateau * (manette.timestamp - this.dernier)) / 1_000;
    }
    this.dernier = manette.timestamp;
  };
}
