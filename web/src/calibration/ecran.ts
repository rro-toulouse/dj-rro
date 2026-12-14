// Écran de calibration de la latence (engine.md §2, PRD M7b, PRD M14 ticket 5), sans DOM ni Web Audio.
// Port de la logique de CalibrationScreen (Unity) : un métronome à taper pour l'offset audio, puis
// un flash pour l'offset vidéo, à la barre d'espace. Entrée commence ou valide, R recommence, Échap
// revient ; une étape se valide seule au seizième tap. À la fin, les offsets partent à `appliquer`.
//
// Le composant Svelte (Calibration.svelte) lit `vue()`, passe le clavier à `touche()` et les clics
// ou les flashs à `temps()`, sur l'horloge de `performance.now()` en secondes. Il relance le
// métronome ou le flash à chaque changement de `generation`, pour qu'aucun temps déjà planifié ne
// manque à l'étape qui repart.

import { message, type Message, type Nombre } from "../i18n/message";
import type { OffsetsUs } from "./offsets";
import { CalibrationSession, type EtapeCalibration } from "./session";

export const BPM = 100;
export const TAPS_PAR_ETAPE = 16;

export interface OptionsEcran {
  /** Offsets de départ : ceux de la session. */
  initial: OffsetsUs;
  /** Reçoit les offsets mesurés, une fois l'étape vidéo validée. */
  appliquer: (offsets: OffsetsUs) => void;
}

/** Ce que l'écran affiche : des messages du catalogue `calibration` (PRD M18). */
export interface VueCalibration {
  consigne: Message;
  compteur: Message | null;
  message: Message | null;
  resultat: Message | null;
  /** Le carré du flash est à l'écran (étape vidéo). */
  flash: boolean;
  /** Boutons montrés. */
  commencer: boolean;
  valider: boolean;
  recommencer: boolean;
}

/** Action que la page doit faire après une touche. */
export type ActionPage = "retour" | null;

const CONSIGNES: Record<EtapeCalibration | "attente", Message> = {
  attente: message("calibration.consigne.attente"),
  audio: message("calibration.consigne.audio"),
  video: message("calibration.consigne.video"),
  fini: message("calibration.consigne.fini"),
};

const ECHEC = message("calibration.echec");

export class EcranCalibration {
  readonly periodeS = 60 / BPM;
  private session: CalibrationSession | null = null;
  private offsets: OffsetsUs;
  private message: Message | null = null;
  private compteurGeneration = 0;

  constructor(private readonly options: OptionsEcran) {
    this.offsets = { ...options.initial };
  }

  get etape(): EtapeCalibration | null {
    return this.session?.etape ?? null;
  }

  /** Change à chaque début, changement d'étape ou reprise d'étape : le métronome ou le flash
   * repartent de zéro. */
  get generation(): number {
    return this.compteurGeneration;
  }

  get resultat(): OffsetsUs {
    return this.session?.resultat ?? { ...this.offsets };
  }

  get nombreTaps(): number {
    return this.session?.nombreTaps ?? 0;
  }

  /** Démarre la calibration à l'étape audio, à partir des derniers offsets. */
  commencer(): void {
    this.offsets = this.resultat;
    this.session = new CalibrationSession(this.offsets);
    this.message = null;
    this.compteurGeneration++;
  }

  /** Un clic du métronome (étape audio) ou un flash (étape vidéo), en secondes. */
  temps(secondes: number): void {
    this.session?.ajouterTemps(secondes);
  }

  /** Un tap, en secondes ; l'étape se valide seule au seizième. */
  tap(secondes: number): void {
    const session = this.session;
    if (session === null || session.etape === "fini") {
      return;
    }
    session.ajouterTap(secondes);
    this.message = null;
    if (session.nombreTaps >= TAPS_PAR_ETAPE) {
      this.valider();
    }
  }

  /** Mesure l'étape en cours. Ratée : la recommence avec un message. Après l'étape vidéo, envoie
   * les offsets à `appliquer`. */
  valider(): boolean {
    const session = this.session;
    if (session === null || session.etape === "fini") {
      return false;
    }
    if (!session.valider()) {
      this.recommencer();
      this.message = ECHEC;
      return false;
    }
    this.message = null;
    this.compteurGeneration++;
    if (this.etape === "fini") {
      this.offsets = session.resultat;
      this.options.appliquer(session.resultat);
    }
    return true;
  }

  /** Oublie les taps de l'étape en cours, et relance son métronome ou son flash. */
  recommencer(): void {
    this.session?.recommencer();
    this.message = null;
    this.compteurGeneration++;
  }

  /** Une touche (`KeyboardEvent.code`) à l'instant `secondes`. `repetee` : répétition automatique,
   * ignorée. */
  touche(code: string, secondes: number, repetee = false): ActionPage {
    if (code === "Escape") {
      return "retour";
    }
    if (repetee) {
      return null;
    }
    const enCours = this.etape === "audio" || this.etape === "video";
    if (code === "Enter" || code === "NumpadEnter") {
      if (enCours) {
        this.valider();
      } else {
        this.commencer();
      }
    } else if (code === "Space" && enCours) {
      this.tap(secondes);
    } else if (code === "KeyR" && enCours) {
      this.recommencer();
    }
    return null;
  }

  vue(): VueCalibration {
    const etape = this.etape;
    const enCours = etape === "audio" || etape === "video";
    const { audioUs, videoUs } = this.resultat;
    return {
      consigne: CONSIGNES[etape ?? "attente"],
      compteur: enCours ? message("calibration.compteur", { n: this.nombreTaps, total: TAPS_PAR_ETAPE }) : null,
      message: this.message,
      resultat: etape === null ? null : offsets({ audioUs, videoUs }),
      flash: etape === "video",
      commencer: !enCours,
      valider: enCours,
      recommencer: enCours,
    };
  }
}

const MILLISECONDES: Intl.NumberFormatOptions = {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
  useGrouping: false,
};

/** « +35,0 » : la milliseconde, au dixième, signée, dans la langue de l'interface. */
export function ms(us: number): Nombre {
  return { nombre: us / 1000, format: MILLISECONDES };
}

/** « Audio : +35,0 ms · Vidéo : -79,9 ms ». */
export function offsets({ audioUs, videoUs }: OffsetsUs): Message {
  return message("calibration.offsets", { audio: ms(audioUs), video: ms(videoUs) });
}
