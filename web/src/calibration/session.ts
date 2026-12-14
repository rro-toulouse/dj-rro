// Déroulé de l'écran de calibration (PRD M7b, PRD M14 ticket 5) : l'étape audio
// (métronome), puis l'étape vidéo (flash), puis terminé. Les instants sont en secondes, sur une même horloge quelconque : la page donne celle de
// `performance.now()`, un test donne les siens.

import type { OffsetsUs } from "./offsets";
import { mesurerTaps } from "./taps";

export type EtapeCalibration = "audio" | "video" | "fini";

export class CalibrationSession {
  private readonly temps: number[] = [];
  private readonly taps: number[] = [];
  private audioUs: number;
  private videoUs: number;
  private etapeCourante: EtapeCalibration = "audio";

  constructor(initial: OffsetsUs) {
    this.audioUs = initial.audioUs;
    this.videoUs = initial.videoUs;
  }

  get etape(): EtapeCalibration {
    return this.etapeCourante;
  }

  /** Offsets courants : ceux de départ, remplacés par chaque étape validée. */
  get resultat(): OffsetsUs {
    return { audioUs: this.audioUs, videoUs: this.videoUs };
  }

  get nombreTaps(): number {
    return this.taps.length;
  }

  get nombreTemps(): number {
    return this.temps.length;
  }

  /** Un clic du métronome (étape audio) ou un flash (étape vidéo), en secondes. */
  ajouterTemps(secondes: number): void {
    if (this.etapeCourante !== "fini") {
      this.temps.push(secondes);
    }
  }

  ajouterTap(secondes: number): void {
    if (this.etapeCourante !== "fini") {
      this.taps.push(secondes);
    }
  }

  /** Mesure l'étape en cours. Réussie : enregistre son offset et passe à l'étape suivante. Ratée
   * (trop peu de taps réguliers) : l'étape et ses taps restent. Une fois terminé, il n'y a plus ni
   * temps ni taps, donc plus de mesure. */
  valider(): boolean {
    const mesure = mesurerTaps(this.temps, this.taps);
    if (mesure === null) {
      return false;
    }
    if (this.etapeCourante === "audio") {
      this.audioUs = mesure.offsetUs;
      this.etapeCourante = "video";
    } else {
      this.videoUs = mesure.offsetUs;
      this.etapeCourante = "fini";
    }
    this.recommencer();
    return true;
  }

  /** Oublie les temps et les taps de l'étape en cours. */
  recommencer(): void {
    this.temps.length = 0;
    this.taps.length = 0;
  }
}
