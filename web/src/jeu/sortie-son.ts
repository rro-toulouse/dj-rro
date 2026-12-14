// La veille de la sortie son (issue #299). Quand Chrome ne reconnaît pas la sortie son, la Partie
// démarre mais l'AudioContext ne tourne pas : l'Output Clock du snapshot reste figée, et la Song
// Position avec elle. La veille le voit de deux façons : l'AudioContext n'est pas `running` une fois
// `resume()` fini, ou l'Output Clock n'avance pas pendant `DELAI_SANS_SORTIE_MS` hors pause.

import { ErreurJoueur } from "../i18n/erreurs";
import type { Snapshot } from "../moteur/etat";

/** L'erreur affichée dans la zone d'erreur de l'interface. */
export const ERREUR_SANS_SORTIE = new ErreurJoueur("erreurs.audio.sansSortie");

/** Temps sans que l'Output Clock avance, hors pause, au-delà duquel la sortie son est jugée absente. */
export const DELAI_SANS_SORTIE_MS = 1500;

/** Ce que la veille lit du moteur : `MoteurWeb`, ou un faux dans les tests. */
export interface MoteurVeille {
  snapshot(): Snapshot | null;
  readonly contexte: { readonly state: AudioContextState };
}

export class VeilleSortieSon {
  /** La dernière Output Clock lue, `null` avant la première ou sans snapshot. */
  private horloge: number | null = null;
  /** Depuis quand (ms) l'Output Clock n'a pas avancé, `null` avant la première frame ou en pause. */
  private depuis: number | null = null;

  constructor(
    private readonly moteur: MoteurVeille,
    private readonly delai = DELAI_SANS_SORTIE_MS,
  ) {}

  /** À appeler une fois `resume()` fini : `true` si l'AudioContext ne tourne pas. */
  contexteMuet(): boolean {
    return this.moteur.contexte.state !== "running";
  }

  /** Une frame à l'instant `maintenant` (ms) : `true` si l'Output Clock n'avance plus depuis le délai. */
  frame(maintenant: number, enPause: boolean): boolean {
    if (enPause) {
      this.depuis = null;
      return false;
    }
    const horloge = this.moteur.snapshot()?.outputClock ?? null;
    // Le compte repart à la première frame, à la reprise d'une pause et à chaque avance de l'horloge.
    if (this.depuis === null || (horloge !== null && horloge !== this.horloge)) {
      this.depuis = maintenant;
    }
    this.horloge = horloge;
    return maintenant - this.depuis >= this.delai;
  }
}
