// Du son des trois Stems aux ondes du Signal (ADR 0021). Chaque ligne est l'onde de son Stem, lue par
// un AnalyserNode : calée sur un passage par zéro montant pour ne pas trembler, puis lissée d'une
// frame à l'autre. Le niveau monte vite et redescend doucement : les ondes ne clignotent pas.

/** Points d'une onde, une ligne de la texture du shader. */
export const POINTS = 256;
/** Échantillons lus par onde, à 48 kHz : 21 ms. */
const FENETRE = 1024;
/** Le niveau efficace qui donne une onde pleine. */
const PLEIN = 0.35;
const MONTEE = 14;
const DESCENTE = 3.5;
const LISSAGE = 26;

export class OndesDuSignal {
  /** Les trois ondes à la suite (Green, Blue, Red), {@link POINTS} points chacune, dans [−1 ; 1]. */
  readonly points = new Float32Array(3 * POINTS);
  /** Le niveau de chaque Stem, de 0 à 1. */
  readonly niveaux = new Float32Array(3);

  /** Suit `echantillons`, les derniers échantillons de chaque Stem, `dt` secondes plus tard. */
  maj(echantillons: readonly Float32Array[], dt: number): void {
    const k = 1 - Math.exp(-LISSAGE * dt);
    for (let lane = 0; lane < 3; lane++) {
      const s = echantillons[lane];
      let somme = 0;
      for (let i = 0; i < s.length; i++) {
        somme += s[i] * s[i];
      }
      const but = Math.min(1, Math.sqrt(somme / s.length) / PLEIN);
      const n = this.niveaux[lane];
      this.niveaux[lane] = n + (but - n) * (1 - Math.exp(-(but > n ? MONTEE : DESCENTE) * dt));

      const depart = passageParZero(s, Math.max(0, s.length - FENETRE));
      const pas = Math.min(FENETRE, s.length) / POINTS;
      for (let i = 0; i < POINTS; i++) {
        // La moyenne d'un pas : elle retire les aigus que la ligne ne peut pas montrer.
        let v = 0;
        for (let j = 0; j < pas; j++) {
          v += s[Math.min(s.length - 1, depart + Math.floor(i * pas) + j)];
        }
        const p = lane * POINTS + i;
        this.points[p] += (Math.max(-1, Math.min(1, v / pas)) - this.points[p]) * k;
      }
    }
  }
}

/** Ce que les menus dessinent à un instant (scene-signal.ts) : l'horloge des ondes au repos, leur
 * place, leur ampleur, la part du son et les {@link POINTS} points de chaque Stem. */
export interface EtatOndes {
  temps: number;
  centre: number;
  amplitude: number;
  son: number;
  points: Float32Array;
}

/** La hauteur, en part de l'écran depuis le bas, de l'onde de rang `rang` (Green, Blue, Red) à
 * l'abscisse `u` de 0 à 1 : la formule du shader des menus. */
export function hauteurDeLOnde({ temps, centre, amplitude, son, points }: EtatOndes, rang: number, u: number, aspect: number): number {
  const x = u * aspect;
  const f = 2.6 + rang * 1.7;
  const repos =
    (Math.sin(x * f + rang * 2.1 + temps * 0.7) * 0.7 + Math.sin(x * f * 2.3 - temps * 1.1 + rang) * 0.2) *
    (0.4 + 0.6 * (0.5 + 0.5 * Math.sin(x * 0.9 + rang * 1.7 - temps * 0.3)) ** 2);
  const i = Math.min(1, Math.max(0, u)) * (POINTS - 1);
  const a = points[rang * POINTS + Math.floor(i)];
  const v = (a + (points[rang * POINTS + Math.ceil(i)] - a) * (i % 1)) * 2.6;
  const joue = (1.35 * v) / (1 + 0.35 * Math.abs(v));
  return centre + (1 - rang) * 0.03 + (repos + (joue - repos) * son) * amplitude;
}

/** Le premier passage par zéro montant avant `limite`, 0 s'il n'y en a pas. */
function passageParZero(s: Float32Array, limite: number): number {
  for (let i = 1; i < limite; i++) {
    if (s[i - 1] <= 0 && s[i] > 0) {
      return i;
    }
  }
  return 0;
}
