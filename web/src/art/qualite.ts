// Ce que le jeu lâche sur une machine lente (ADR 0022) : quand les frames durent trop, la
// rémanence disparaît, puis la résolution du bloom baisse, puis les ondes du Signal quittent
// l'horizon. Les Notes, les Fils et la ligne de frappe ne changent jamais. La baisse est définitive
// jusqu'au rechargement de la page : remonter ferait osciller le rendu.

/** Une frame plus longue est lente, en ms : au-delà d'une image ratée à 60 Hz, avec de la marge. */
const LENTE_MS = 20;
/** Au-delà, l'intervalle n'est pas une frame (onglet caché, écran sans rendu) : ignoré. */
const HORS_JEU_MS = 250;
/** Frames d'une fenêtre de mesure, et frames lentes à partir desquelles le jeu lâche un palier. */
const FENETRE = 60;
const TROP = 15;
/** Résolution du bloom à chaque palier, en part de sa résolution normale ; le premier palier ne
 * lâche que la rémanence. */
const ECHELLES: readonly number[] = [1, 1, 0.5, 0.25];
/** Le dernier palier lâche le Signal. */
const SANS_SIGNAL = ECHELLES.length;

export class Qualite {
  private palier = 0;
  private frames = 0;
  private lentes = 0;

  /** La traînée des Fils reste d'une frame à l'autre. */
  get remanence(): boolean {
    return this.palier === 0;
  }

  get echelle(): number {
    return ECHELLES[Math.min(this.palier, ECHELLES.length - 1)];
  }

  /** Les ondes du Signal se dessinent encore à l'horizon. */
  get signal(): boolean {
    return this.palier < SANS_SIGNAL;
  }

  /** Une frame de `ms` millisecondes ; vrai quand un palier vient d'être lâché. */
  mesurer(ms: number): boolean {
    if (ms > HORS_JEU_MS || this.palier === SANS_SIGNAL) {
      return false;
    }
    this.lentes += ms > LENTE_MS ? 1 : 0;
    if (++this.frames < FENETRE) {
      return false;
    }
    const baisse = this.lentes >= TROP;
    this.frames = 0;
    this.lentes = 0;
    this.palier += baisse ? 1 : 0;
    return baisse;
  }
}
