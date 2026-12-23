// La ligne idéale d'une Zone de crossfade freestyle (docs/art/notes.md N9 et N16) : en pointillé, elle
// passe par les positions du Crossfader que suggèrent les repères, dans le repère du marqueur. Suivre
// la ligne, c'est garder le marqueur dessus. Logique pure.

import type { CrossfadeTrack, WirePoint } from "../highway/crossfade-track";
import type { HighwayLayout } from "../highway/highway-layout";
import { ThemeColor } from "../highway/theme";
import type { CrossfaderZone, Note, Zone } from "../highway/timeline";
import { melanger, Z_RAIL, type RoleTrait, type Trait } from "./traits";

const POSITION: Readonly<Record<CrossfaderZone, number>> = { green: -1, centre: 0, blue: 1 };

/** À partir de `frames`, le Crossfader est suggéré en `cible`, [−1 ; +1]. */
interface Pas {
  frames: number;
  cible: number;
}

/** Les positions suggérées dans `zone` : le Crossfader attendu, puis chaque repère. Un repère tenu
 * rend la main à sa fin, un repère ponctuel la garde jusqu'au suivant. */
function pasDeLaZone(zone: Zone, notes: readonly Note[], track: CrossfadeTrack): Pas[] {
  const attendu = (frames: number) => POSITION[track.expected(frames)];
  const reperes = notes
    .filter((n) => n.kind === "freestyle" && n.startFrames >= zone.startFrames && n.startFrames < zone.endFrames)
    .sort((a, b) => a.startFrames - b.startFrames);
  const pas: Pas[] = [{ frames: zone.startFrames, cible: attendu(zone.startFrames) }];
  reperes.forEach((n, i) => {
    pas.push({ frames: n.startFrames, cible: POSITION[n.target] });
    const suivant = reperes[i + 1]?.startFrames ?? zone.endFrames;
    if (n.endFrames > n.startFrames && n.endFrames < suivant) {
      pas.push({ frames: n.endFrames, cible: attendu(n.endFrames) });
    }
  });
  return pas;
}

/** La position suggérée à `frames`, [−1 ; +1] ; `null` hors d'une Zone de crossfade freestyle. */
export function crossfaderIdeal(zones: readonly Zone[], notes: readonly Note[], track: CrossfadeTrack, frames: number): number | null {
  const zone = zones.find((z) => z.kind === "freestyle-crossfade" && z.startFrames <= frames && frames < z.endFrames);
  return zone ? positionA(pasDeLaZone(zone, notes, track), frames) : null;
}

const positionA = (pas: readonly Pas[], frames: number): number => pas.reduce((c, p) => (p.frames <= frames ? p.cible : c), pas[0].cible);

const NOIR = new ThemeColor(0, 0, 0);
const BLANC = new ThemeColor(1, 1, 1);
/** Tiret de la ligne et vide qui le suit. */
const TIRET = 0.26;
const PERIODE = 0.42;
const LARGEUR = 0.09;
const Y_LIGNE = 0.03;
const Y_FOND = 0.035;
const Y_CHEVRON = 0.05;
/** Le double chevron : écart de chacun au centre, demi-profondeur, demi-largeur, et ses tirets en part
 * d'un bras. */
const ECART = 0.15;
const DEMI_Z = 0.36;
const DEMI_X = 0.12;
const TIRETS_DU_BRAS: readonly (readonly [number, number])[] = [[0.02, 0.26], [0.4, 0.64], [0.78, 1]];
/** Rayon du fond noir qui détache le chevron de la ligne. */
const RAYON_FOND = 0.3;

/** Ce qu'il faut pour placer la ligne à une frame. */
export interface VueDeLaLigne {
  layout: HighwayLayout;
  track: CrossfadeTrack;
  notes: readonly Note[];
  affichee: number;
  couleur: ThemeColor;
  eclat: number;
  /** L'heure des animations, et le goût du joueur pour elles. */
  t: number;
  calme: boolean;
}

function poser(sortie: Trait[], role: RoleTrait, a: WirePoint, b: WirePoint, y: number, largeur: number, couleur: ThemeColor, eclat: number): void {
  sortie.push({ role, lane: "all", a, b, y, largeur, couleur, eclat, raccord: false });
}

/** Le chevron d'un repère qui commence à `frames` est à l'écran. */
export function repereVisible(layout: HighwayLayout, frames: number, affichee: number): boolean {
  const z = layout.z(frames, affichee);
  return z > -DEMI_Z && z < layout.config.length;
}

/** La ligne de `zone` et le chevron de chacune de ses marches. */
export function traitsDeLaLigne(zone: Zone, vue: VueDeLaLigne, sortie: Trait[]): void {
  const { layout, track, notes, affichee, eclat } = vue;
  const couleur = melanger(vue.couleur, BLANC, 0.15);
  const longueur = layout.config.length;
  const pas = pasDeLaZone(zone, notes, track);
  const chemin: WirePoint[] = [];
  let x = layout.crossfaderX(pas[0].cible);
  for (const p of pas) {
    const z = layout.z(p.frames, affichee);
    const vers = layout.crossfaderX(p.cible);
    chemin.push({ x, z }, { x: vers, z });
    // Le premier pas est l'entrée de la Zone.
    if (p !== pas[0] && repereVisible(layout, p.frames, affichee)) {
      const sens = Math.sign(vers - x || vers);
      traitsDuChevron((x + vers) / 2, z, sens, vue, sortie);
    }
    x = vers;
  }
  chemin.push({ x, z: layout.z(zone.endFrames, affichee) });

  // Les tirets sont calés sur l'entrée de la Zone : ils avancent avec elle.
  let parcouru = 0;
  for (let i = 0; i + 1 < chemin.length; i++) {
    const [a, b] = [chemin[i], chemin[i + 1]];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    if (l > 1e-6 && b.z > 0 && a.z < longueur) {
      const point = (d: number): WirePoint => ({ x: a.x + ((b.x - a.x) * d) / l, z: a.z + ((b.z - a.z) * d) / l });
      // La part visible du morceau, entre la ligne de frappe et l'horizon.
      const droit = b.z - a.z > 1e-6;
      const de = droit ? Math.max(0, -a.z) : 0;
      const fin = droit ? Math.min(l, longueur - a.z) : l;
      for (let k = Math.floor((parcouru + de) / PERIODE); k * PERIODE < parcouru + fin; k++) {
        const debut = Math.max(de, k * PERIODE - parcouru);
        const bout = Math.min(fin, k * PERIODE + TIRET - parcouru);
        if (bout - debut > 1e-4) {
          poser(sortie, "ideal", point(debut), point(bout), Y_LIGNE, LARGEUR, couleur, eclat * 1.3);
        }
      }
    }
    parcouru += l;
  }
  if (zone.startFrames <= affichee) {
    // Devant la ligne de frappe, la ligne descend au rail du marqueur, là où il doit être.
    const ici = layout.crossfaderX(positionA(pas, affichee));
    for (const [de, a] of [[Z_RAIL, Z_RAIL * 0.7], [Z_RAIL * 0.42, Z_RAIL * 0.12]]) {
      poser(sortie, "ideal", { x: ici, z: de }, { x: ici, z: a }, Y_LIGNE, LARGEUR, couleur, eclat * 1.3);
    }
  }
}

/** Le chevron d'un repère visible posé hors de toute Zone freestyle : le format le permet. */
export function traitsDuRepereIsole(note: Note, vue: VueDeLaLigne, sortie: Trait[]): void {
  const cible = POSITION[note.target];
  traitsDuChevron(vue.layout.crossfaderX(cible) / 2, vue.layout.z(note.startFrames, vue.affichee), cible, vue, sortie);
}

/** Le double chevron d'un crossfade, en tirets : le même geste, mais facultatif. Ses deux chevrons
 * s'allument l'un après l'autre dans le sens du geste. */
function traitsDuChevron(x: number, z: number, sens: number, { couleur, eclat, t, calme }: VueDeLaLigne, sortie: Trait[]): void {
  const cote = sens < 0 ? -1 : 1;
  const bandes = 10;
  const pas = (2 * RAYON_FOND) / bandes;
  for (let i = 0; i < bandes; i++) {
    const dz = -RAYON_FOND + (i + 0.5) * pas;
    const dx = Math.sqrt(RAYON_FOND ** 2 - dz ** 2);
    poser(sortie, "fond", { x: x - dx, z: z + dz }, { x: x + dx, z: z + dz }, Y_FOND, pas * 1.05, NOIR, 1);
  }
  const cycle = (t * 2) % 1;
  for (const [rang, ecart] of [-ECART, ECART].entries()) {
    const vague = calme ? 0.3 : 0.8 * Math.exp(-8 * Math.abs(cycle - 0.3 - 0.3 * rang));
    for (const bras of [-1, 1]) {
      const point = (k: number): WirePoint => ({ x: x + cote * (ecart + DEMI_X * (1 - 2 * k)), z: z + bras * DEMI_Z * k });
      for (const [de, a] of TIRETS_DU_BRAS) {
        poser(sortie, "suggestion", point(de), point(a), Y_CHEVRON, 0.075, couleur, eclat * (0.9 + vague));
      }
    }
  }
}
