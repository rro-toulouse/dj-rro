// Temps de frame de l'overlay de debug (PRD M14, ticket 4) : p50 et p99 sur une fenêtre des
// dernières frames (une minute à 60 images par seconde par défaut), et nombre de frames au-delà de
// 16,7 ms (une image ratée à 60 Hz) depuis le début de la Partie.

/** Une frame plus longue rate une image à 60 Hz, en ms. */
export const SEUIL_MS = 16.7;

export class MesureFrames {
  private readonly durees: Float64Array;
  private readonly tri: Float64Array;
  private n = 0;
  private suivante = 0;
  private auDela_ = 0;
  private frames_ = 0;

  constructor(fenetre = 3_600) {
    this.durees = new Float64Array(fenetre);
    this.tri = new Float64Array(fenetre);
  }

  /** Frames mesurées depuis le début. */
  get frames(): number {
    return this.frames_;
  }

  /** Frames au-delà de 16,7 ms depuis le début. */
  get auDela(): number {
    return this.auDela_;
  }

  /** Une frame de `ms` millisecondes. */
  ajouter(ms: number): void {
    this.durees[this.suivante] = ms;
    this.suivante = (this.suivante + 1) % this.durees.length;
    this.n = Math.min(this.n + 1, this.durees.length);
    this.frames_++;
    if (ms > SEUIL_MS) {
      this.auDela_++;
    }
  }

  /** Le centile `p` (dans ]0 ; 1]) des frames de la fenêtre, au rang le plus proche ; NaN sans
   * frame. */
  centile(p: number): number {
    if (this.n === 0) {
      return Number.NaN;
    }
    const tri = this.tri.subarray(0, this.n);
    tri.set(this.durees.subarray(0, this.n));
    tri.sort();
    return tri[Math.max(0, Math.ceil(p * this.n) - 1)];
  }

  reinitialiser(): void {
    this.n = 0;
    this.suivante = 0;
    this.auDela_ = 0;
    this.frames_ = 0;
  }
}
