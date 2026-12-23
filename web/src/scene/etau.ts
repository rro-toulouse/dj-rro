// L'étau d'une Zone de centre forcé (docs/art/notes.md N12 ; ADR 0022) : deux rails partent des butées
// du Crossfader, se resserrent sur son marqueur avant l'entrée, le tiennent pendant la Zone et se
// rouvrent après la sortie. Le jeu tient le Crossfader au centre : le joueur n'a rien à faire.
// Logique pure.

import type { WirePoint } from "../highway/crossfade-track";
import { ThemeColor } from "../highway/theme";
import { melanger, Z_RAIL, type RoleTrait, type Trait } from "./traits";

const BLANC = new ThemeColor(1, 1, 1);
/** Des rails serrés au centre : le marqueur tient entre eux, et un palet Red les dépasse. */
export const DEMI_ETAU = 0.36;
/** Profondeur de l'entonnoir, avant l'entrée et après la sortie. */
const ENTONNOIR = 1.8;
const LARGEUR = 0.06;
const Y_RAILS = 0.02;
/** Un mors va d'un rail au bord du marqueur. */
const BORD_MARQUEUR = 0.17;
const LARGEUR_MORS = 0.12;
const Y_MORS = 0.05;

/** Une Zone de `z0` à `z1`, coupée à `arriere` et à `horizon` ; ses rails partent de `±ouvert`. */
export interface Etau {
  z0: number;
  z1: number;
  ouvert: number;
  arriere: number;
  horizon: number;
}

export function traitsDeLEtau({ z0, z1, ouvert, arriere, horizon }: Etau, couleur: ThemeColor, eclat: number, sortie: Trait[]): void {
  const poser = (role: RoleTrait, a: WirePoint, b: WirePoint, y: number, largeur: number, teinte: ThemeColor, e: number) =>
    sortie.push({ role, lane: "all", a, b, y, largeur, couleur: teinte, eclat: e, raccord: true });
  const profil: WirePoint[] = [
    { x: ouvert, z: z0 - ENTONNOIR },
    { x: DEMI_ETAU, z: z0 },
    { x: DEMI_ETAU, z: z1 },
    { x: ouvert, z: z1 + ENTONNOIR },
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
      poser("zone", point(de), point(fin), Y_RAILS, LARGEUR, couleur, eclat * 1.2);
    }
    if (z0 <= 0 && z1 > 0) {
      poser("mors", { x: cote * DEMI_ETAU, z: Z_RAIL }, { x: cote * BORD_MARQUEUR, z: Z_RAIL }, Y_MORS, LARGEUR_MORS, clair, eclat * 1.4);
    }
  }
}
