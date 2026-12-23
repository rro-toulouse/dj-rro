// Snapshot du moteur sous seqlock dans un SharedArrayBuffer (PRD M12, docs/web/files-moteur.md).
//
// Un seul écrivain (le worklet, à la fin de chaque process()), des lecteurs (la page, à chaque
// frame). Le compteur de séquence est impair pendant une publication : une lecture qui le voit
// impair, ou qui le voit changer, est refusée et sera refaite à la frame suivante.

/** Mots de l'en-tête : compteur de séquence, réservé (les données restent alignées sur 8 octets). */
const SEQUENCE = 0;
const ENTETE_MOTS = 2;

export class SnapshotSab {
  private readonly entete: Int32Array;
  private readonly donnees: Int32Array;
  private readonly mots: number;

  /** SAB d'un snapshot de `mots` mots. */
  static creer(mots: number): SharedArrayBuffer {
    return new SharedArrayBuffer((ENTETE_MOTS + mots) * 4);
  }

  constructor(sab: SharedArrayBuffer, mots: number) {
    this.entete = new Int32Array(sab, 0, ENTETE_MOTS);
    this.donnees = new Int32Array(sab, ENTETE_MOTS * 4, mots);
    this.mots = mots;
  }

  /** Écrivain : publie le snapshot qui commence au mot `debut` de `source`. */
  publier(source: Int32Array, debut: number): void {
    Atomics.add(this.entete, SEQUENCE, 1);
    for (let i = 0; i < this.mots; i++) {
      this.donnees[i] = source[debut + i];
    }
    Atomics.add(this.entete, SEQUENCE, 1);
  }

  /** Lecteur : rien n'a encore été publié, le SAB est à zéro. */
  vierge(): boolean {
    return Atomics.load(this.entete, SEQUENCE) === 0;
  }

  /** Lecteur : copie le snapshot dans `dest`. `false` si une publication était en cours : `dest`
   * est alors incohérent, et la lecture est à refaire. */
  lire(dest: Int32Array): boolean {
    const avant = Atomics.load(this.entete, SEQUENCE);
    if ((avant & 1) !== 0) {
      return false;
    }
    for (let i = 0; i < this.mots; i++) {
      dest[i] = this.donnees[i];
    }
    return Atomics.load(this.entete, SEQUENCE) === avant;
  }
}
