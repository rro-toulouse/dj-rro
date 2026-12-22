// La cadence du Signal (ADR 0021) : un décor ne doit pas ralentir un Import ou la navigation. Sans
// carte graphique, le navigateur dessine avec le processeur, et un fond en plein écran à chaque frame
// l'occupe en entier. Le Signal chronomètre donc son dessin et, s'il est lent, se repose ensuite.

/** Au-delà, en ms, un dessin est lent : deux frames à 60 Hz, et de la marge. */
const LENT = 50;
/** Le repos après un dessin lent, en multiples de sa durée. */
const REPOS = 4;

export class Cadence {
  /** Le départ du dessin chronométré ; `null` : aucun en cours. */
  private depart: number | null = null;
  private reprise = 0;

  /** Peut-on dessiner à l'instant `t` ? `fini` : le GPU a fini le dessin chronométré. */
  prete(t: number, fini: boolean): boolean {
    if (this.depart !== null) {
      const duree = t - this.depart;
      if (!fini) {
        return duree <= LENT;
      }
      this.depart = null;
      if (duree > LENT) {
        this.reprise = t + REPOS * duree;
      }
    }
    return t >= this.reprise;
  }

  /** Le Signal n'est plus demandé (une Partie) : le dessin en cours n'est plus chronométré, sa durée
   * compterait toute l'interruption. */
  interrompre(): void {
    this.depart = null;
  }

  /** Un dessin part à `t` ; `true` s'il est à chronométrer. */
  dessinee(t: number): boolean {
    if (this.depart !== null) {
      return false;
    }
    this.depart = t;
    return true;
  }
}
