// File SPSC de messages de taille fixe dans un SharedArrayBuffer (PRD M12, docs/web/files-moteur.md).
//
// Un seul producteur, un seul consommateur, chacun sur son thread, chacun avec son propre objet
// FileSab sur le même SAB. Les indices sont lus et écrits par Atomics ; les messages sont copiés
// mot à mot (Int32), sans créer de vue : rien n'alloue hors du constructeur.

/** Mots de l'en-tête : index d'écriture, index de lecture, messages perdus, réservé. */
const ECRITURE = 0;
const LECTURE = 1;
const PERDUS = 2;
const ENTETE_MOTS = 4;

export class FileSab {
  private readonly entete: Int32Array;
  private readonly donnees: Int32Array;
  private readonly capacite: number;
  private readonly mots: number;
  private readonly masque: number;

  /** SAB d'une file de `capacite` messages (puissance de 2) de `motsParMessage` mots. */
  static creer(capacite: number, motsParMessage: number): SharedArrayBuffer {
    return new SharedArrayBuffer((ENTETE_MOTS + capacite * motsParMessage) * 4);
  }

  constructor(sab: SharedArrayBuffer, capacite: number, motsParMessage: number) {
    if (capacite <= 0 || (capacite & (capacite - 1)) !== 0) {
      throw new RangeError(`capacity ${capacite}: a power of 2 is expected`);
    }
    this.entete = new Int32Array(sab, 0, ENTETE_MOTS);
    this.donnees = new Int32Array(sab, ENTETE_MOTS * 4, capacite * motsParMessage);
    this.capacite = capacite;
    this.mots = motsParMessage;
    this.masque = capacite - 1;
  }

  /** Producteur : écrit le message qui commence au mot `debut` de `source`. `false` si la file est pleine. */
  ecrire(source: Int32Array, debut: number): boolean {
    const ecriture = Atomics.load(this.entete, ECRITURE);
    const lecture = Atomics.load(this.entete, LECTURE);
    if (((ecriture - lecture) | 0) >= this.capacite) {
      return false;
    }
    const base = (ecriture & this.masque) * this.mots;
    for (let i = 0; i < this.mots; i++) {
      this.donnees[base + i] = source[debut + i];
    }
    Atomics.store(this.entete, ECRITURE, (ecriture + 1) | 0);
    return true;
  }

  /** Producteur : écrit `n` messages consécutifs depuis le mot `debut` de `source` ; ceux qui ne
   * tiennent pas sont jetés et comptés. Renvoie le nombre de messages jetés. */
  ecrireDepuis(source: Int32Array, debut: number, n: number): number {
    let perdus = 0;
    for (let k = 0; k < n; k++) {
      if (!this.ecrire(source, debut + k * this.mots)) {
        perdus++;
      }
    }
    if (perdus > 0) {
      Atomics.add(this.entete, PERDUS, perdus);
    }
    return perdus;
  }

  /** Consommateur : copie au plus `max` messages vers `dest`, à partir du mot `debut`. Renvoie
   * leur nombre. */
  vider(dest: Int32Array, debut: number, max: number): number {
    let lecture = Atomics.load(this.entete, LECTURE);
    const ecriture = Atomics.load(this.entete, ECRITURE);
    let n = 0;
    while (lecture !== ecriture && n < max) {
      const base = (lecture & this.masque) * this.mots;
      const cible = debut + n * this.mots;
      for (let i = 0; i < this.mots; i++) {
        dest[cible + i] = this.donnees[base + i];
      }
      lecture = (lecture + 1) | 0;
      n++;
    }
    Atomics.store(this.entete, LECTURE, lecture);
    return n;
  }

  /** Messages jetés par `ecrireDepuis` depuis la création de la file. */
  perdus(): number {
    return Atomics.load(this.entete, PERDUS);
  }
}
