// Le décompte « 3, 2, 1 » d'une Partie de Playlist : un chiffre par seconde, jusqu'à la première Note.
// Le Pré-roll ne dure que deux secondes : si la première Note vient trop tôt, le Play attend ce qui
// manque, le moteur figé au début du Pré-roll. Il attend aussi que la première image soit dessinée : elle
// fige la page, et entamerait le 3 avant qu'il ne se voie. L'attente est dans la page : ni le moteur, ni
// l'Enregistrement, ni le rejeu ne changent.

const SECONDE = 48_000;
/** Le Pré-roll du moteur (DEFAULT_PREROLL_FRAMES, rro-core). */
const PREROLL = 2 * SECONDE;
const CHIFFRES = 3;
/** Ce qu'une image consomme au plus de l'attente, en ms : celle qui charge la scène est bien plus
 * longue, et le joueur n'y voit pas encore le 3. */
const IMAGE_MAX = 100;

/** La position de la première Note, en frames ; le début du Mix s'il n'en a pas. */
export function premiereNote(notes: readonly { start: number }[]): number {
  return notes.length === 0 ? 0 : notes.reduce((debut, n) => Math.min(debut, n.start), Infinity);
}

export class Decompte {
  private parti = false;
  private imageDessinee = false;
  /** Ce qu'il reste à attendre avant le Play, en frames. */
  private attente: number;
  /** Le dernier chiffre montré ; au-delà de 3 avant le décompte, 0 une fois la première Note passée.
   * Il ne remonte jamais : la Song Position recule un peu au Play (la latence de sortie), et de
   * beaucoup au Rewind. */
  private dernier = CHIFFRES + 1;

  /** `premiere` : la position de la première Note, en frames. */
  constructor(private readonly premiere: number) {
    this.attente = Math.max(0, CHIFFRES * SECONDE - PREROLL - premiere);
  }

  /** Le Play n'est pas encore donné. */
  get enAttente(): boolean {
    return !this.parti;
  }

  /** Une image, `ms` après la précédente, hors pause : `true` quand l'attente finit, une fois ; c'est le moment du Play. */
  avancer(ms: number): boolean {
    if (this.parti) {
      return false;
    }
    if (!this.imageDessinee) {
      this.imageDessinee = true;
      return false;
    }
    this.attente = Math.max(0, this.attente - (Math.min(ms, IMAGE_MAX) * SECONDE) / 1000);
    this.parti = this.attente === 0;
    return this.parti;
  }

  /** Le Play est donné, ou le sera par la reprise d'une pause : plus rien à attendre. */
  partir(): void {
    this.parti = true;
    this.attente = 0;
  }

  /** Le chiffre à montrer à la Song Position `position`, `null` hors du décompte. */
  chiffre(position: number): number | null {
    const reste = this.premiere - position + this.attente;
    this.dernier = Math.min(this.dernier, Math.max(0, Math.ceil(reste / SECONDE)));
    return this.dernier > 0 && this.dernier <= CHIFFRES ? this.dernier : null;
  }
}
