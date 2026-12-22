// Ce que le code dessine sur le highway (ADR 0022) : un Fil par Lane, la ligne de frappe, ses
// anneaux et les lignes de temps, en traits plats dans le repère du highway. Logique pure : la vue
// (VueTraits, vues.ts) les dessine.

import type { WirePoint } from "../highway/crossfade-track";
import { HighwayLayout, type WireSegment } from "../highway/highway-layout";
import { ThemeColor, type Theme } from "../highway/theme";
import type { Lane, Tempo } from "../highway/timeline";

export type RoleTrait = "fil" | "ligne" | "anneau" | "temps";

/** Un trait de `a` à `b`, à la hauteur `y`, de la couleur `couleur` émise à `eclat`. */
export interface Trait {
  role: RoleTrait;
  /** La Lane d'un Fil ou d'un anneau ; `all` pour les autres. */
  lane: Lane;
  a: WirePoint;
  b: WirePoint;
  y: number;
  largeur: number;
  couleur: ThemeColor;
  eclat: number;
  /** La vue prolonge le trait d'une demi-largeur à chaque bout, pour fermer les angles ; pas un
   * tiret, qui garde sa longueur. */
  raccord: boolean;
}

export const LARGEUR_FIL = 0.05;
export const Y_FIL = 0;
const Y_TEMPS = -0.04;
const Y_LIGNE = 0.005;
const Y_ANNEAU = 0.006;
/** Rayons des trois anneaux du logo autour d'un Fil, en unités. */
export const RAYONS_ANNEAUX: readonly number[] = [0.17, 0.265, 0.36];
const COTES_ANNEAU = 24;
/** Part de blanc dans la couleur d'un anneau. */
const BLANC_ANNEAU = 0.25;
/** Éclat d'un Fil coupé par le Crossfader, en part de son éclat. */
export const PART_COUPEE = 0.25;
/** Temps par mesure : le premier est plus marqué. */
const TEMPS_PAR_MESURE = 4;
const ECLAT_TEMPS = 0.07;
const ECLAT_MESURE = 0.16;

/** Gain du Stem de `lane` à la position `crossfader` du Crossfader, courbe de coupe du moteur
 * (docs/engine.md §3.2). Red ne passe pas par le Crossfader. */
export function gainDeCoupe(lane: Lane, crossfader: number): number {
  if (lane !== "green" && lane !== "blue") {
    return 1;
  }
  const vers = lane === "blue" ? crossfader : -crossfader;
  return Math.min(1, Math.max(0, (vers + 0.95) / 0.1));
}

/** Les traits du Fil de `lane` : ses segments (`wireSegments`), à partir de `arriere` derrière la
 * ligne de frappe. */
export function traitsDuFil(
  lane: Lane,
  segments: readonly WireSegment[],
  arriere: number,
  couleur: ThemeColor,
  eclat: number,
  theme: Theme,
  sortie: Trait[],
): void {
  const poser = (a: WirePoint, b: WirePoint, teinte: ThemeColor, raccord: boolean) =>
    sortie.push({ role: "fil", lane, a, b, y: Y_FIL, largeur: LARGEUR_FIL, couleur: teinte, eclat, raccord });
  const premier = segments[0];
  if (premier && Math.abs(premier.a.z) < 1e-4) {
    poser({ z: arriere, x: premier.a.x }, premier.a, couleur, false);
  }
  for (const s of segments) {
    if (Math.hypot(s.b.z - s.a.z, s.b.x - s.a.x) < 1e-4) {
      continue;
    }
    // Seul un spike va en biais : ses deux flancs prennent le jeton Spike.
    const biais = Math.abs(s.b.z - s.a.z) > 1e-4 && Math.abs(s.b.x - s.a.x) > 1e-4;
    poser(s.a, s.b, biais ? theme.spike : couleur, !s.dashed);
  }
}

/** La ligne de frappe, d'un bord à l'autre à `demi` du centre. */
export function traitDeFrappe(demi: number, couleur: ThemeColor, eclat: number): Trait {
  return { role: "ligne", lane: "all", a: { z: 0, x: -demi }, b: { z: 0, x: demi }, y: Y_LIGNE, largeur: 0.035, couleur, eclat, raccord: false };
}

/** Les trois anneaux du Fil de `lane` sur la ligne de frappe, centrés en `x`. */
export function traitsDesAnneaux(lane: Lane, x: number, couleur: ThemeColor, eclat: number, blanc: ThemeColor, sortie: Trait[]): void {
  const teinte = melanger(couleur, blanc, BLANC_ANNEAU);
  for (const rayon of RAYONS_ANNEAUX) {
    const point = (i: number): WirePoint => {
      const angle = (i / COTES_ANNEAU) * 2 * Math.PI;
      return { x: x + Math.cos(angle) * rayon, z: Math.sin(angle) * rayon };
    };
    for (let i = 0; i < COTES_ANNEAU; i++) {
      sortie.push({ role: "anneau", lane, a: point(i), b: point(i + 1), y: Y_ANNEAU, largeur: 0.022, couleur: teinte, eclat, raccord: true });
    }
  }
}

/** Une ligne en travers par temps, de la ligne de frappe au bout du highway, d'après les Markers de
 * tempo : chacun règne de sa position au suivant, et le premier aussi avant elle. */
export function traitsDesTemps(
  layout: HighwayLayout,
  tempos: readonly Tempo[],
  affichee: number,
  demi: number,
  couleur: ThemeColor,
  sortie: Trait[],
): void {
  const fin = affichee + layout.config.lookaheadSeconds * 48_000;
  for (let i = 0; i < tempos.length; i++) {
    const { startFrames, beatFrames } = tempos[i];
    const depuis = i === 0 ? affichee : Math.max(affichee, startFrames);
    const suivant = tempos[i + 1]?.startFrames ?? Number.POSITIVE_INFINITY;
    if (!(beatFrames > 0)) {
      continue;
    }
    for (let k = Math.ceil((depuis - startFrames) / beatFrames); ; k++) {
      const position = startFrames + k * beatFrames;
      if (position > fin || position >= suivant) {
        break;
      }
      const z = layout.z(position, affichee);
      const mesure = ((k % TEMPS_PAR_MESURE) + TEMPS_PAR_MESURE) % TEMPS_PAR_MESURE === 0;
      sortie.push({
        role: "temps",
        lane: "all",
        a: { z, x: -demi },
        b: { z, x: demi },
        y: Y_TEMPS,
        largeur: mesure ? 0.04 : 0.025,
        couleur,
        eclat: mesure ? ECLAT_MESURE : ECLAT_TEMPS,
        raccord: false,
      });
    }
  }
}

export function melanger(a: ThemeColor, b: ThemeColor, t: number): ThemeColor {
  return new ThemeColor(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
}
