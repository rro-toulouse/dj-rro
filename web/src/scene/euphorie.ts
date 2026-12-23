// L'ouverture et la fermeture du filtre de l'Euphoria, et la montée de la teinte du Rewind
// (ADR 0022). Logique pure.

/** Durées du filtre de l'Euphoria, en secondes, à l'ouverture et à la fermeture. */
export const OUVERTURE_FILTRE = 0.75;
export const FERMETURE_FILTRE = 0.55;

/** Un niveau de 0 à 1 qui suit un état, en `montee` puis `descente` secondes. La première frame
 * prend l'état tel quel : une image figée ne dépend pas de ce qui l'a précédée. */
export class Rampe {
  private niveau: number | null = null;
  private precedente = 0;

  constructor(
    private readonly montee: number,
    private readonly descente: number,
  ) {}

  avancer(actif: boolean, secondes: number): number {
    const ecoule = Math.max(0, secondes - this.precedente);
    this.precedente = secondes;
    if (this.niveau === null) {
      this.niveau = actif ? 1 : 0;
    } else {
      const pas = actif ? ecoule / this.montee : -ecoule / this.descente;
      this.niveau = Math.min(1, Math.max(0, this.niveau + pas));
    }
    return this.niveau;
  }
}

/** Le rayon de l'anneau du filtre ouvert de `niveau`, en parts de la hauteur de l'écran : il part
 * de la ligne de frappe, traverse l'écran à vitesse constante et finit au-delà des coins. */
export function rayonDeLAnneau(niveau: number): number {
  return 2 * niveau;
}
