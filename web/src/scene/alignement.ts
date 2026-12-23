// Au départ d'une Partie, les ondes des menus deviennent les Fils (ADR 0022), pendant le Pré-roll.
// L'avancée ne dépend que de la Song Position : le Mix n'attend pas, et un instant figé donne
// toujours la même image. Logique pure.

import type { WirePoint } from "../highway/crossfade-track";
import { HighwayFraming, type CameraPose, type Vec3 } from "../highway/highway-framing";
import type { ThemeColor } from "../highway/theme";
import type { Lane } from "../highway/timeline";
import { hauteurDeLOnde, type EtatOndes } from "../signal/ondes";
import { ELARGI, LARGEUR_FIL, Y_FIL, type Trait } from "./traits";

/** Durée du Pré-roll du moteur (`DEFAULT_PREROLL_FRAMES`), en frames. */
export const PREROLL = 2 * 48_000;
/** Durée de l'alignement, en frames : 1,2 s. */
const DUREE = 57_600;
/** Song Position où les Fils sont en place : 0,8 s avant la première Note possible. */
export const FIN_ALIGNEMENT = -PREROLL + DUREE;

/** L'alignement à une frame : son avancée, de 0 (les ondes des menus) à 1 (les Fils), les ondes
 * telles que les menus les ont laissées, et le rapport largeur / hauteur de l'écran. */
export interface Alignement {
  k: number;
  ondes: EtatOndes;
  aspect: number;
}

/** L'avancée de l'alignement à la position affichée : 1 d'emblée quand la Partie recommence ou que
 * le joueur préfère moins d'animations. */
export function avanceAlignement(affichee: number, { recommence, calme }: { recommence: boolean; calme: boolean }): number {
  return recommence || calme ? 1 : Math.min(1, Math.max(0, (affichee + PREROLL) / DUREE));
}

/** Les points d'une onde qui devient un Fil. */
const POINTS_DU_FIL = 96;
/** Les points sont plus serrés près du joueur. */
const RESSERRE = 2.2;
/** Demi-épaisseur d'une onde des menus, en part de la hauteur de l'écran. */
const DEMI_ONDE = 0.0022;
/** Éclat d'une onde au départ. */
const ECLAT_ONDE = 1;
/** Part de l'alignement que Red, au centre, attend avant de partir. */
const RETARD_RED = 0.25;

const RADIANS = Math.PI / 180;
const melange = (a: number, b: number, t: number) => a + (b - a) * t;
/** Départ et arrivée en douceur. */
const adouci = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Le Fil de `lane` en chemin : de l'onde des menus, à l'écran, à sa place sur le highway, où `x`
 * donne son abscisse à la profondeur `z`. */
export function traitsDeLAlignement(
  lane: "green" | "blue" | "red",
  { k, ondes, aspect }: Alignement,
  cadrage: CameraPose,
  x: (z: number) => number,
  arriere: number,
  longueur: number,
  couleur: ThemeColor,
  eclat: number,
  sortie: Trait[],
): void {
  // L'ordre des ondes des menus : Green, Blue, Red.
  const rang = lane === "green" ? 0 : lane === "blue" ? 1 : 2;
  const retard = lane === "red" ? RETARD_RED : 0;
  const part = adouci(Math.max(0, (k - retard) / (1 - retard)));
  const t = cadrage.pitchDegrees * RADIANS;
  const tanV = Math.tan((cadrage.verticalFovDegrees * RADIANS) / 2);
  // L'onde de Blue est lue à l'envers : son bout droit vient vers le joueur.
  const u = (s: number) => (lane === "blue" ? 1 - s : s);
  const v = (s: number) => hauteurDeLOnde(ondes, rang, u(s), aspect);
  const point = (j: number): { centre: Vec3; travers: Vec3 } => {
    const s = j / POINTS_DU_FIL;
    const z = arriere + (longueur - arriere) * s ** RESSERRE;
    const fil = { x: x(z), y: Y_FIL, z };
    const profondeur = HighwayFraming.depth(cadrage, fil);
    const onde = HighwayFraming.unproject(cadrage, aspect, { x: u(s), y: v(s) }, profondeur);
    // L'épaisseur de l'onde est en travers de sa pente à l'écran ; celle du Fil, couchée.
    const pas = 0.5 / POINTS_DU_FIL;
    const [avant, apres] = [Math.max(0, s - pas), Math.min(1, s + pas)];
    const [du, dv] = [(u(apres) - u(avant)) * aspect, v(apres) - v(avant)];
    const signe = du < 0 ? -1 : 1;
    const demi = (2 * DEMI_ONDE * profondeur * tanV * signe) / Math.hypot(du, dv);
    const [droite, haut] = [-dv * demi, du * demi];
    return {
      centre: { x: melange(onde.x, fil.x, part), y: melange(onde.y, fil.y, part), z: melange(onde.z, fil.z, part) },
      travers: {
        x: melange(droite, (LARGEUR_FIL + ELARGI * Math.max(0, z)) / 2, part),
        y: melange(haut * Math.cos(t), 0, part),
        z: melange(haut * Math.sin(t), 0, part),
      },
    };
  };
  let a = point(0);
  for (let j = 1; j <= POINTS_DU_FIL; j++) {
    const b = point(j);
    const bout = (p: Vec3): WirePoint => ({ x: p.x, z: p.z });
    sortie.push({
      role: "fil",
      lane: lane as Lane,
      a: bout(a.centre),
      b: bout(b.centre),
      y: a.centre.y,
      yb: b.centre.y,
      travers: { a: a.travers, b: b.travers },
      largeur: LARGEUR_FIL,
      couleur,
      eclat: melange(ECLAT_ONDE, eclat, part),
      raccord: false,
    });
    a = b;
  }
}
