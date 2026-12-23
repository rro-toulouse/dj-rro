// Les effets d'un coup réussi qui ne sont pas des Fils ni des anneaux (ADR 0022) : ses étincelles
// et son onde de choc. Logique pure, et sans état : tout se déduit de l'âge du coup, les étincelles
// étant tirées d'une graine. Le même instant donne toujours la même image.

import type { Coup } from "../highway/highway-feedback";
import type { ThemeColor } from "../highway/theme";
import { melanger, type Trait } from "./traits";

/** Une onde de choc : son centre sur le highway, son rayon (en part de la hauteur de l'écran) et sa
 * force, le déplacement de l'image dans la même unité. */
export interface Onde {
  x: number;
  z: number;
  rayon: number;
  force: number;
}

/** Ce que les coups, les ratés, l'Euphoria et le Rewind font à l'image entière : la page
 * l'applique après le rendu. */
export interface EffetsEcran {
  ondes: Onde[];
  /** De 0 à 1. */
  glitch: number;
  /** L'ouverture du filtre de l'Euphoria et la teinte du Rewind, de 0 à 1. */
  euphorie: number;
  rembobinage: number;
  /** La pulsation du dernier temps, de 0 à 1 : la lueur de l'horizon respire avec elle. */
  pulsation: number;
  /** Le joueur préfère moins d'animations : le filtre apparaît en fondu, sans anneau. */
  calme: boolean;
}

export const SANS_EFFETS: EffetsEcran = { ondes: [], glitch: 0, euphorie: 0, rembobinage: 0, pulsation: 0, calme: false };

/** Étincelles d'un coup : autour de la ligne de frappe, puis le long du Fil. */
const RADIALES = 24;
const FILANTES = 8;
const DUREE_ONDE = 0.7;
const FORCE_ONDE = 0.007;
const Y_ETINCELLE = 0.05;
/** La queue d'une étincelle : sa position ce temps plus tôt, en secondes. */
const QUEUE = 0.04;

/** Un nombre de [0 ; 1[ tiré de la graine. */
function tirer(graine: number): number {
  const x = Math.sin(graine * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Le chemin parcouru au temps `t` à la vitesse 1, freinée de `frein`. */
const chemin = (t: number, frein: number) => (1 - Math.exp(-frein * t)) / frein;

/** Les étincelles du coup, parties du Fil en `x` ; quatre fois moins en mouvement réduit. */
export function traitsDesEtincelles(coup: Coup, x: number, couleur: ThemeColor, blanc: ThemeColor, calme: boolean, sortie: Trait[]): void {
  const part = calme ? 0.25 : 1;
  for (let i = 0; i < Math.ceil(RADIALES * part); i++) {
    const g = (coup.note * 97 + i) * 4;
    const duree = 0.3 + 0.5 * tirer(g);
    if (coup.age >= duree) {
      continue;
    }
    const angle = 0.44 + 2.26 * tirer(g + 1);
    const vitesse = 1 + 4 * tirer(g + 2);
    const point = (t: number) => {
      const d = vitesse * chemin(t, 1.5);
      return { x: x + Math.cos(angle) * d, y: Y_ETINCELLE + Math.sin(angle) * d - 3 * t * t };
    };
    const a = point(coup.age);
    const b = point(Math.max(0, coup.age - QUEUE));
    const longueur = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const demi = 0.012;
    sortie.push({
      role: "etincelle",
      lane: coup.lane,
      a: { x: a.x, z: 0 },
      b: { x: b.x, z: 0 },
      y: a.y,
      yb: b.y,
      largeur: 2 * demi,
      travers: { a: { x: (-(b.y - a.y) / longueur) * demi, y: ((b.x - a.x) / longueur) * demi, z: 0 }, b: { x: 0, y: 0, z: 0 } },
      couleur: i % 3 ? couleur : blanc,
      eclat: 3.5 * (1 - coup.age / duree),
      raccord: false,
    });
  }
  for (let i = 0; i < Math.ceil(FILANTES * part); i++) {
    const g = (coup.note * 89 + i) * 4 + 2000;
    const duree = 0.5;
    if (coup.age >= duree) {
      continue;
    }
    const vitesse = 18 + 30 * tirer(g);
    const cote = (tirer(g + 1) - 0.5) * 0.3;
    const z = (t: number) => vitesse * chemin(t, 3);
    const travers = { x: 0.015, y: 0, z: 0 };
    sortie.push({
      role: "etincelle",
      lane: coup.lane,
      a: { x: x + cote, z: z(coup.age) },
      b: { x: x + cote, z: z(Math.max(0, coup.age - QUEUE)) },
      y: Y_ETINCELLE,
      largeur: 0.03,
      travers: { a: travers, b: { x: 0, y: 0, z: 0 } },
      couleur: melanger(couleur, blanc, 0.6),
      eclat: 2.5 * (1 - coup.age / duree),
      raccord: false,
    });
  }
}

/** L'onde de choc du coup, centrée sur le Fil en `x` ; `null` une fois éteinte. */
export function onde(coup: Coup, x: number): Onde | null {
  const reste = 1 - coup.age / DUREE_ONDE;
  return reste > 0 ? { x, z: 0, rayon: coup.age * 0.9, force: FORCE_ONDE * reste * reste } : null;
}
