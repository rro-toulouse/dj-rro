// L'écran guidé de la calibration des platines (PRD M15, ticket 4) : un seul écran, dans
// l'application, ouvert par « Calibrer » dans la section « Commandes » des Réglages. Il enchaîne les
// étapes que déclare la capacité `calibration` de l'Input Device actif, déjà ouvert : pour chacune,
// la consigne, puis la mesure entre « Commencer » et « Valider ». Une étape dont la mesure ne suffit
// pas est à refaire ; à la fin, la calibration produite est gardée dans les Réglages.
//
// La vue est calculée ici, en messages du catalogue `platines` (PRD M18) ; l'interface Svelte
// (ui/CalibrationPlatine.svelte) l'affiche.

import { message, type Message } from "../i18n/message";
import type { Calibrable, MesureCalibration } from "./input-devices";

/** `consigne` : l'étape attend « Commencer » ; `mesure` : l'appareil est lu jusqu'à « Valider » ;
 * `fini` : la calibration est produite. */
export type EtatCalibration = "consigne" | "mesure" | "fini";

export interface VueCalibration {
  /** Le nom de l'Input Device calibré. */
  appareil: Message;
  /** « Étape 1 sur 3 : Repos ». */
  etape: Message;
  consigne: Message;
  etat: EtatCalibration;
  /** Ce que la mesure voit pendant l'étape. */
  apercu: Message | null;
  /** Pourquoi l'étape est à refaire, ou pourquoi la calibration n'est pas gardée. */
  erreur: Message | null;
  /** La calibration produite, une fois finie. */
  resultat: Message | null;
}

export class EcranCalibration<C = unknown> {
  private readonly mesure: MesureCalibration<C>;
  private index = 0;
  private etat: EtatCalibration = "consigne";
  private erreur: Message | null = null;
  private resultat: Message | null = null;
  private arretee = false;

  /** `garder` : la calibration produite, à écrire dans les Réglages. */
  constructor(
    private readonly appareil: Message,
    private readonly calibrable: Calibrable<C>,
    private readonly garder: (calibration: C) => Promise<void>,
  ) {
    this.mesure = calibrable.mesurer();
  }

  /** « Commencer » : la mesure de l'étape en cours repart de zéro. */
  commencer(): void {
    if (this.etat === "fini") {
      return;
    }
    this.erreur = null;
    this.etat = "mesure";
    this.mesure.commencer(this.calibrable.etapes[this.index].id);
  }

  /** « Valider » : l'étape suivante, ou la calibration, gardée ; la promesse suit son écriture. */
  async valider(): Promise<void> {
    if (this.etat !== "mesure") {
      return;
    }
    const erreur = this.mesure.finir();
    if (erreur !== null) {
      this.erreur = erreur;
      this.etat = "consigne";
      return;
    }
    if (this.index + 1 < this.calibrable.etapes.length) {
      this.index++;
      this.etat = "consigne";
      return;
    }
    const calibration = this.mesure.resultat();
    this.arreter();
    this.etat = "fini";
    this.resultat = this.calibrable.decrire(calibration);
    try {
      await this.garder(calibration);
    } catch (e) {
      this.erreur = message("platines.nonGardee", { raison: e instanceof Error ? e.message : String(e) });
    }
  }

  /** Quitte l'écran : la mesure s'arrête, et rien n'est gardé avant la fin. */
  annuler(): void {
    this.arreter();
  }

  vue(): VueCalibration {
    const etapes = this.calibrable.etapes;
    const etape = etapes[this.index];
    return {
      appareil: this.appareil,
      etape: message("platines.etape", { n: this.index + 1, total: etapes.length, titre: etape.titre }),
      consigne: etape.consigne,
      etat: this.etat,
      apercu: this.etat === "mesure" ? this.mesure.apercu() : null,
      erreur: this.erreur,
      resultat: this.resultat,
    };
  }

  private arreter(): void {
    if (!this.arretee) {
      this.arretee = true;
      this.mesure.arreter();
    }
  }
}
