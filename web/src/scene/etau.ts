// L'étau d'une Zone de centre forcé (docs/art/notes.md N12 ; ADR 0022) : deux rails encadrent le
// centre pendant la Zone, un crochet marque leurs bouts, et deux mors tiennent le marqueur du
// Crossfader. Le jeu tient le Crossfader au centre : le joueur n'a rien à faire, et les rails restent
// en retrait des Fils et des Notes.
// Logique pure.

import type { WirePoint } from "../highway/crossfade-track";
import { ThemeColor } from "../highway/theme";
import { melanger, Z_RAIL, type RoleTrait, type Trait } from "./traits";

const BLANC = new ThemeColor(1, 1, 1);
/** Des rails serrés au centre : le marqueur tient entre eux, et un palet Red les dépasse. */
export const DEMI_ETAU = 0.36;
/** Le crochet d'un bout de rail : autant vers l'extérieur qu'au-delà de la Zone. */
const CROCHET = 0.15;
const LARGEUR = 0.02;
/** Parts de l'éclat d'une Note : les rails s'effacent, les crochets se lisent de loin, les mors sont vifs. */
const PART_RAIL = 0.3;
const PART_CROCHET = 0.6;
const PART_MORS = 1.1;
const Y_RAILS = 0.02;
/** Un mors va d'un rail au bord du marqueur. */
const BORD_MARQUEUR = 0.17;
const LARGEUR_MORS = 0.12;
const Y_MORS = 0.05;

/** Une Zone de `z0` à `z1`, coupée à `arriere` et à `horizon`. */
export interface Etau {
  z0: number;
  z1: number;
  arriere: number;
  horizon: number;
}

export function traitsDeLEtau({ z0, z1, arriere, horizon }: Etau, couleur: ThemeColor, eclat: number, sortie: Trait[]): void {
  const poser = (role: RoleTrait, a: WirePoint, b: WirePoint, y: number, largeur: number, teinte: ThemeColor, e: number) =>
    sortie.push({ role, lane: "all", a, b, y, largeur, couleur: teinte, eclat: e, raccord: true });
  const profil: WirePoint[] = [
    { x: DEMI_ETAU + CROCHET, z: z0 - CROCHET },
    { x: DEMI_ETAU, z: z0 },
    { x: DEMI_ETAU, z: z1 },
    { x: DEMI_ETAU + CROCHET, z: z1 + CROCHET },
  ];
  const clair = melanger(couleur, BLANC, 0.2);
  for (const cote of [-1, 1]) {
    for (let i = 0; i + 1 < profil.length; i++) {
      const [a, b] = [profil[i], profil[i + 1]];
      const [de, fin] = [Math.max(a.z, arriere), Math.min(b.z, horizon)];
      if (de >= fin) {
        continue;
      }
      const point = (z: number): WirePoint => ({ x: cote * (a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z)), z });
      poser("zone", point(de), point(fin), Y_RAILS, LARGEUR, couleur, eclat * (a.x === b.x ? PART_RAIL : PART_CROCHET));
    }
    if (z0 <= 0 && z1 > 0) {
      poser("mors", { x: cote * DEMI_ETAU, z: Z_RAIL }, { x: cote * BORD_MARQUEUR, z: Z_RAIL }, Y_MORS, LARGEUR_MORS, clair, eclat * PART_MORS);
    }
  }
}
