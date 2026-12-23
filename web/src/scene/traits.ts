// Ce que le code dessine sur le highway (ADR 0022) : un Fil par Lane, la ligne de frappe, ses
// anneaux, les lignes de temps et les ondes du Signal à l'horizon, en traits dans le repère du highway. Logique pure : la vue
// (VueTraits, vues.ts) les dessine.

import type { WirePoint } from "../highway/crossfade-track";
import type { Vec3 } from "../highway/highway-framing";
import { HighwayLayout, type WireSegment } from "../highway/highway-layout";
import { ThemeColor, type Theme } from "../highway/theme";
import type { Lane, Tempo } from "../highway/timeline";

export type RoleTrait = "fil" | "ligne" | "rail" | "anneau" | "temps" | "signal" | "etincelle" | "brin" | "zone" | "bouton" | "disque" | "cadran" | "aiguille" | "ideal" | "suggestion" | "fond" | "mors";

/** Ce qui fait bouger les Fils et le Signal à une frame : le niveau et la position, en secondes, de
 * chaque Stem. */
export interface LectureStems {
  niveaux: Readonly<Record<"green" | "blue" | "red", number>>;
  secondes: Readonly<Record<"green" | "blue" | "red", number>>;
  /** Le joueur préfère moins d'animations. */
  calme: boolean;
  /** La machine suit : le Signal se dessine. */
  signal: boolean;
}

/** Un trait de `a` à `b`, à la hauteur `y` (`yb` à son bout, sinon la même), de la couleur `couleur` émise à `eclat`. */
export interface Trait {
  role: RoleTrait;
  /** La Lane d'un Fil ou d'un anneau ; `all` pour les autres. */
  lane: Lane;
  a: WirePoint;
  b: WirePoint;
  y: number;
  yb?: number;
  largeur: number;
  couleur: ThemeColor;
  eclat: number;
  /** La vue prolonge le trait d'une demi-largeur à chaque bout, pour fermer les angles ; pas un
   * tiret, qui garde sa longueur. */
  raccord: boolean;
  /** Le trait est dressé face à la caméra, et non couché sur le highway : au loin, vu à ras, un
   * trait en travers couché n'aurait plus d'épaisseur. */
  debout?: boolean;
  /** La demi-épaisseur du trait à chaque bout, à la place de `largeur` : pour un Fil encore en
   * chemin depuis les ondes des menus (alignement.ts). */
  travers?: { a: Vec3; b: Vec3 };
}

export const LARGEUR_FIL = 0.05;
export const Y_FIL = 0;
/** Élargissement d'un trait par unité de profondeur : un Fil ne disparaît pas au loin. */
export const ELARGI = 0.002;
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
/** Vibration d'un Fil dont le Stem est à plein, en unités, et sa part en mouvement réduit. */
const VIBRATION = 0.1;
const PART_CALME = 0.3;
/** Longueur d'un morceau de Fil qui vibre : la vibration a une période de 8 unités. */
const MORCEAU = 0.4;
/** Les brins de l'Euphoria : rayon autour du Fil, tours par unité de profondeur et par seconde
 * (moins en mouvement réduit), largeur, part de la couleur d'Euphoria et éclat. */
const RAYON_BRIN = 0.15;
const TOURS_Z = 1.5;
const TOURS_S = 6;
const TOURS_S_CALME = 1;
const LARGEUR_BRIN = 0.025;
const TEINTE_BRIN = 0.4;
const ECLAT_BRIN = 0.75;
/** Les brins naissent derrière la ligne de frappe, entre ces profondeurs. */
const BRIN_DE = 0.2;
const BRIN_A = 2.5;
/** Les ondes du Signal : profondeur au-delà du highway, demi-largeur, hauteur au repos, ampleur au
 * repos et de plus à plein, éclat (sous le seuil du bloom) et traits par moitié. */
const Z_SIGNAL = 1.05;
const DEMI_SIGNAL = 24;
const Y_SIGNAL = 0.2;
const REPOS_SIGNAL = 0.25;
const PLEIN_SIGNAL = 1;
const ECLAT_SIGNAL = 0.6;
const COTES_SIGNAL = 48;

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
 * ligne de frappe. La pointe d'un spike a son propre éclat, `eclatSpike` : elle seule l'annonce, et
 * doit se lire sur un Fil coupé. */
export function traitsDuFil(
  lane: Lane,
  segments: readonly WireSegment[],
  arriere: number,
  couleur: ThemeColor,
  eclat: number,
  theme: Theme,
  sortie: Trait[],
  vibration: Vibration | null = null,
  eclair: Eclair | null = null,
  eclatSpike = eclat,
): void {
  const poser = (a: WirePoint, b: WirePoint, teinte: ThemeColor, raccord: boolean, vif = eclat) => {
    const morceaux = vibration || eclair ? Math.max(1, Math.ceil((b.z - a.z) / MORCEAU)) : 1;
    let depuis = a;
    for (let i = 1; i <= morceaux; i++) {
      const t = i / morceaux;
      const vers = i === morceaux ? b : { z: a.z + (b.z - a.z) * t, x: a.x + (b.x - a.x) * t };
      const y = Y_FIL + (vibration?.(depuis.z) ?? 0);
      const yb = Y_FIL + (vibration?.(vers.z) ?? 0);
      sortie.push({ role: "fil", lane, a: depuis, b: vers, y, yb, largeur: LARGEUR_FIL, couleur: teinte, eclat: vif * (eclair?.((depuis.z + vers.z) / 2) ?? 1), raccord });
      depuis = vers;
    }
  };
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
    poser(s.a, s.b, biais ? theme.spike : couleur, !s.dashed, biais ? eclatSpike : eclat);
  }
}

/** La hauteur d'un Fil qui vibre, à la profondeur `z`. */
export type Vibration = (z: number) => number;

/** La vibration d'un Fil, d'après le niveau et la position de son Stem ; `null` pour un Stem
 * silencieux. Elle est nulle sur la ligne de frappe et au bout du highway. */
export function vibration(lane: "green" | "blue" | "red", stems: LectureStems, longueur: number): Vibration | null {
  const ampleur = VIBRATION * stems.niveaux[lane] * (stems.calme ? PART_CALME : 1);
  if (!(ampleur > 0)) {
    return null;
  }
  const phase = Math.sin(stems.secondes[lane] * 47 + RANG[lane]);
  return (z) => ampleur * phase * fuseau(z, longueur);
}

/** Le facteur d'éclat d'un Fil à la profondeur `z`, quand un éclair le remonte. */
export type Eclair = (z: number) => number;

/** Vitesse de l'éclair d'un coup, en unités par seconde, sa demi-longueur et son gain. */
const VITESSE_ECLAIR = 45;
const LONGUEUR_ECLAIR = 2.2;
const GAIN_ECLAIR = 3.5;
/** Vibration d'un coup et d'une Note tenue, en unités. */
const VIBRATION_COUP = 0.22;
const VIBRATION_TENUE = 0.12;

/** L'éclair des coups d'âges `ages` (secondes) sur un Fil ; `null` sans coup. */
export function eclair(ages: readonly number[]): Eclair | null {
  if (ages.length === 0) {
    return null;
  }
  return (z) => ages.reduce((f, age) => f + GAIN_ECLAIR * Math.exp(-(((z - age * VITESSE_ECLAIR) / LONGUEUR_ECLAIR) ** 2)), 1);
}

/** La vibration d'un Fil frappé (âges des coups, en secondes) ou tenu, à l'instant `t` ; `null` au
 * repos. Elle est nulle sur la ligne de frappe et au bout du highway. */
export function vibrationDesCoups(
  lane: "green" | "blue" | "red",
  ages: readonly number[],
  tenue: boolean,
  t: number,
  calme: boolean,
  longueur: number,
): Vibration | null {
  const coups = ages.reduce((a, age) => a + VIBRATION_COUP * Math.exp(-5 * age), 0);
  const ampleur = (coups + (tenue ? VIBRATION_TENUE : 0)) * (calme ? PART_CALME : 1);
  if (!(ampleur > 0)) {
    return null;
  }
  const phase = Math.sin(t * 47 + RANG[lane]);
  return (z) => ampleur * phase * fuseau(z, longueur);
}

/** Un Fil est immobile à moins de `PINCE_DE` d'une Note, et vibre à plein au-delà de `PINCE_A`. */
const PINCE_DE = 0.7;
const PINCE_A = 1.3;

/** La vibration d'un Fil pincé par les Notes posées dessus, aux profondeurs `notes` : sans cela, il
 * passerait par-dessus leur corps, qui est plat. */
export function pincer(vibre: Vibration, notes: readonly number[]): Vibration {
  if (notes.length === 0) {
    return vibre;
  }
  return (z) => {
    const proche = notes.reduce((d, n) => Math.min(d, Math.abs(z - n)), Infinity);
    return vibre(z) * Math.min(1, Math.max(0, (proche - PINCE_DE) / (PINCE_A - PINCE_DE)));
  };
}

/** La forme d'un Fil qui vibre : des nœuds sur la ligne de frappe et au bout du highway. */
function fuseau(z: number, longueur: number): number {
  return Math.sin(Math.min(1, Math.max(0, z / longueur)) * 5 * Math.PI) * Math.min(1, Math.max(0, z / 1.5));
}

const RANG = { green: 0, red: 1, blue: 2 } as const;

/** L'onde de `lane` à l'horizon, de part et d'autre du point de fuite. */
export function traitsDuSignal(
  lane: "green" | "blue" | "red",
  stems: LectureStems,
  longueur: number,
  couleur: ThemeColor,
  sortie: Trait[],
  part = 1,
): void {
  const i = RANG[lane];
  const t = stems.calme ? 0 : stems.secondes[lane];
  const ampleur = REPOS_SIGNAL + PLEIN_SIGNAL * stems.niveaux[lane];
  const z = longueur * Z_SIGNAL;
  for (const [sens, h] of [[-1, 0], [1, 1]]) {
    const point = (j: number) => {
      const u = j / COTES_SIGNAL;
      const onde = Math.sin(u * (7 + i * 2) - t * (1.1 + i * 0.3) + i * 2 + h) * 0.7 + Math.sin(u * 19 - t * 2.3 + i) * 0.25;
      return { x: sens * u * DEMI_SIGNAL, y: Y_SIGNAL + onde * ampleur * Math.min(1, u / 0.35) };
    };
    let a = point(0);
    for (let j = 1; j <= COTES_SIGNAL; j++) {
      const b = point(j);
      // Elle naît au point de fuite et s'éteint vers les bords.
      const milieu = (j - 0.5) / COTES_SIGNAL;
      const fondu = Math.min(1, 0.35 + 0.65 * (milieu / 0.2)) * Math.min(1, (1 - milieu) / 0.4);
      sortie.push({ role: "signal", lane, a: { x: a.x, z }, b: { x: b.x, z }, y: a.y, yb: b.y, largeur: 0.03, couleur, eclat: ECLAT_SIGNAL * fondu * part, raccord: false, debout: true });
      a = b;
    }
  }
}

/** L'Euphoria à une frame : son ouverture (0 à 1), la pulsation du temps et l'heure des
 * animations. */
export interface Brins {
  ouverture: number;
  pulsation: number;
  secondes: number;
  calme: boolean;
}

/** Trois brins qui s'enroulent autour des morceaux `fil` d'un Fil et filent vers le joueur. */
export function traitsDesBrins(fil: readonly Trait[], couleur: ThemeColor, euphorie: ThemeColor, brins: Brins, sortie: Trait[]): void {
  const teinte = melanger(couleur, euphorie, TEINTE_BRIN);
  const rayon = RAYON_BRIN * brins.ouverture * (0.8 + 0.35 * brins.pulsation);
  const tour = brins.secondes * (brins.calme ? TOURS_S_CALME : TOURS_S);
  for (const { lane, a, b, y, yb = y } of fil) {
    const morceaux = Math.max(1, Math.ceil((b.z - a.z) / MORCEAU));
    for (let v = 0; v < 3; v++) {
      const point = (i: number) => {
        const t = i / morceaux;
        const z = a.z + (b.z - a.z) * t;
        const part = Math.min(1, Math.max(0, (z - BRIN_DE) / (BRIN_A - BRIN_DE)));
        const angle = z * TOURS_Z + tour + (v * 2 * Math.PI) / 3;
        const r = rayon * part * part * (3 - 2 * part);
        return { x: a.x + (b.x - a.x) * t + Math.cos(angle) * r, y: y + (yb - y) * t + Math.sin(angle) * r, z };
      };
      let de = point(0);
      for (let i = 1; i <= morceaux; i++) {
        const vers = point(i);
        if (vers.z > BRIN_DE) {
          sortie.push({ role: "brin", lane, a: { x: de.x, z: de.z }, b: { x: vers.x, z: vers.z }, y: de.y, yb: vers.y, largeur: LARGEUR_BRIN, couleur: teinte, eclat: ECLAT_BRIN * brins.ouverture, raccord: false });
        }
        de = vers;
      }
    }
  }
}

/** La ligne de frappe, d'un bord à l'autre à `demi` du centre. */
export function traitDeFrappe(demi: number, couleur: ThemeColor, eclat: number): Trait {
  return { role: "ligne", lane: "all", a: { z: 0, x: -demi }, b: { z: 0, x: demi }, y: Y_LIGNE, largeur: 0.035, couleur, eclat, raccord: false };
}

/** Le rail du marqueur du Crossfader, devant la ligne de frappe : hors des anneaux et des Notes que le
 * joueur y frappe. */
export const Z_RAIL = -0.62;

/** Le rail du marqueur, d'une butée du Crossfader à l'autre, à `demi` du centre. */
export function traitDuRail(demi: number, couleur: ThemeColor, eclat: number): Trait {
  return { role: "rail", lane: "all", a: { z: Z_RAIL, x: -demi }, b: { z: Z_RAIL, x: demi }, y: Y_LIGNE, largeur: 0.012, couleur, eclat, raccord: false };
}

/** Les trois anneaux du Fil de `lane` sur la ligne de frappe, centrés en `x`. */
export function traitsDesAnneaux(lane: Lane, x: number, couleur: ThemeColor, eclat: number, blanc: ThemeColor, sortie: Trait[], frappe = 0): void {
  const teinte = melanger(couleur, blanc, BLANC_ANNEAU + 0.25 * frappe);
  for (const [rang, repos] of RAYONS_ANNEAUX.entries()) {
    // Frappé, chaque anneau gonfle, le plus grand le plus.
    const rayon = repos * (1 + frappe * (0.12 + rang * 0.16));
    const point = (i: number): WirePoint => {
      const angle = (i / COTES_ANNEAU) * 2 * Math.PI;
      return { x: x + Math.cos(angle) * rayon, z: Math.sin(angle) * rayon };
    };
    for (let i = 0; i < COTES_ANNEAU; i++) {
      sortie.push({ role: "anneau", lane, a: point(i), b: point(i + 1), y: Y_ANNEAU, largeur: 0.022 * (1 + 0.8 * frappe), couleur: teinte, eclat: eclat * (1 + 1.5 * frappe), raccord: true });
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
