// L'enveloppe d'un Stem (ADR 0022) : son niveau au fil du temps, calculé une fois au chargement du
// Mix, puis lu à la position de son Deck. Elle fait bouger les Fils et le Signal d'une Partie : un
// Scratch bouge son Fil, et un instant figé donne toujours la même image.

/** Frames entre deux mesures : 10 ms à 48 kHz. */
const PAS = 480;
/** Le niveau efficace qui donne 1, comme les ondes des menus. */
export const PLEIN = 0.35;
/** Vitesse de la retombée, par seconde. */
const DESCENTE = 3.5;

export class Enveloppe {
  /** `niveaux` : un niveau de 0 à 1 toutes les `pas` frames. */
  constructor(
    private readonly niveaux: Float32Array,
    private readonly pas = PAS,
  ) {}

  /** L'enveloppe d'un Stem, de ses canaux. Le niveau monte d'un coup et retombe doucement. */
  static calculer(canaux: readonly Float32Array[]): Enveloppe {
    const frames = canaux[0]?.length ?? 0;
    const niveaux = new Float32Array(Math.ceil(frames / PAS));
    const retombee = Math.exp((-DESCENTE * PAS) / 48_000);
    let precedent = 0;
    for (let n = 0; n < niveaux.length; n++) {
      const debut = n * PAS;
      const fin = Math.min(frames, debut + PAS);
      let somme = 0;
      for (const canal of canaux) {
        for (let i = debut; i < fin; i++) {
          somme += canal[i] * canal[i];
        }
      }
      const niveau = Math.min(1, Math.sqrt(somme / ((fin - debut) * canaux.length)) / PLEIN);
      precedent = Math.max(niveau, precedent * retombee);
      niveaux[n] = precedent;
    }
    return new Enveloppe(niveaux);
  }

  /** Le niveau à la position `frames`, 0 hors du Stem. */
  lire(frames: number): number {
    // Une mesure vaut pour le milieu de son pas.
    const x = frames / this.pas - 0.5;
    if (frames < 0 || frames >= this.niveaux.length * this.pas) {
      return 0;
    }
    const i = Math.max(0, Math.floor(x));
    const j = Math.min(this.niveaux.length - 1, i + 1);
    return this.niveaux[i] + (this.niveaux[j] - this.niveaux[i]) * Math.max(0, x - i);
  }
}

/** Les enveloppes des trois Stems d'un Mix. */
export type Enveloppes = Readonly<Record<"green" | "blue" | "red", Enveloppe>>;
