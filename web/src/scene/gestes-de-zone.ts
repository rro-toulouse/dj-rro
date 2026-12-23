// Le geste d'une Zone, dessiné par code (docs/art/notes.md N6, N8, N10, N11 ; ADR 0022) : le bouton
// d'une Zone de sample, le disque d'une Scratch Zone, le cadran d'une Zone d'effets, entre deux
// rails. Il arrive avec l'entrée de la Zone, se pose sur la ligne de frappe et suit alors ce que fait le
// joueur. Logique pure : la vue (VueTraits, vues.ts) dessine les traits.

import type { WirePoint } from "../highway/crossfade-track";
import { ThemeColor } from "../highway/theme";
import type { Lane, ZoneKind } from "../highway/timeline";
import { melanger, type RoleTrait, type Trait } from "./traits";

/** Ce que fait le joueur, lu dans le snapshot du moteur : ses boutons (un bit par bouton), la valeur
 * des effets [0 ; 1] et la position affichée de chaque Deck, en frames. */
export interface Gestes {
  boutons: number;
  effet: number;
  decks: Readonly<Record<"green" | "blue", number>>;
}

/** Aucun bouton, et l'effet à sa valeur de départ (docs/engine.md §5.1). */
export const AU_REPOS: Gestes = { boutons: 0, effet: 0.5, decks: { green: 0, blue: 0 } };

/** Bit de chaque Lane dans `Gestes.boutons`. */
const BITS: Readonly<Record<Lane, number>> = { green: 1, red: 2, blue: 4, all: 0 };

/** Le code dessine le geste de cette Zone, à la place d'une plaque et d'une icône. */
export const aSonGeste = (kind: ZoneKind): boolean => kind === "sample" || kind === "scratch" || kind === "effect";

const NOIR = new ThemeColor(0, 0, 0);
const BLANC = new ThemeColor(1, 1, 1);
const Y_RAIL = 0.01;
/** Le geste passe au-dessus des anneaux et des Fils, et sous les chevrons. */
const Y_FOND = 0.03;
const Y_TRAIT = 0.04;
const Y_AIGUILLE = 0.05;
/** Rayon du bouton d'une Zone de sample, du disque et de son bouton central. */
const RAYON_BOUTON = 0.42;
const RAYON_DISQUE = 0.62;
const RAYON_CENTRE = 0.2;
/** Part du rayon d'un bouton que prend sa touche, et ce qu'elle perd enfoncée. */
const TOUCHE = 0.58;
const ENFONCEE = 0.12;
/** Sillons du disque, en part de son rayon. */
const SILLONS: readonly number[] = [0.82, 0.68, 0.54];
/** Tours de plateau par seconde de Deck à vitesse normale (docs/engine.md §3.3). */
const TOURS_PAR_SECONDE = 0.4;
/** Le cadran d'une Lane, et l'aplatissement de celui de toutes les Lanes. */
const RAYON_CADRAN = 0.6;
const HAUTEUR_CADRAN = 0.75;
const APLATI = 0.83;
const COTES = 32;
const COTES_CADRAN = 40;
const GRADUATIONS = 8;
/** Ondes qui appellent l'appui avant l'entrée d'une Zone de sample, par seconde. */
const ONDES_S = 2;

/** Une Zone visible, à la profondeur `z` de son geste, sur son Fil en `x`. */
export interface GesteDeZone {
  kind: ZoneKind;
  lane: Lane;
  x: number;
  z: number;
  /** La Zone est en cours : son geste est posé sur la ligne de frappe. */
  posee: boolean;
  /** Largeur entre ses rails. */
  largeur: number;
}

interface Pinceau {
  lane: Lane;
  sortie: Trait[];
}

function trait({ lane, sortie }: Pinceau, role: RoleTrait, a: WirePoint, b: WirePoint, y: number, largeur: number, couleur: ThemeColor, eclat: number, raccord = true): void {
  sortie.push({ role, lane, a, b, y, largeur, couleur, eclat, raccord });
}

/** Un arc d'ellipse de `de` à `a` radians, 0 vers la droite et π/2 vers l'horizon. */
function arc(p: Pinceau, role: RoleTrait, x: number, z: number, rx: number, rz: number, de: number, a: number, cotes: number, y: number, largeur: number, couleur: ThemeColor, eclat: number): void {
  const point = (i: number): WirePoint => {
    const angle = de + ((a - de) * i) / cotes;
    return { x: x + Math.cos(angle) * rx, z: z + Math.sin(angle) * rz };
  };
  for (let i = 0; i < cotes; i++) {
    trait(p, role, point(i), point(i + 1), y, largeur, couleur, eclat);
  }
}

/** Un rond plein, en bandes d'un bord à l'autre. */
function rond(p: Pinceau, role: RoleTrait, x: number, z: number, rayon: number, y: number, couleur: ThemeColor, eclat: number): void {
  const bandes = 14;
  const pas = (2 * rayon) / bandes;
  for (let i = 0; i < bandes; i++) {
    const dz = -rayon + (i + 0.5) * pas;
    const dx = Math.sqrt(rayon * rayon - dz * dz);
    trait(p, role, { x: x - dx, z: z + dz }, { x: x + dx, z: z + dz }, y, pas * 1.05, couleur, eclat, false);
  }
}

/** Un bouton couché : un anneau autour d'une touche claire, qui s'enfonce et s'allume. */
function bouton(p: Pinceau, role: RoleTrait, x: number, z: number, rayon: number, appuye: boolean, couleur: ThemeColor, eclat: number): void {
  rond(p, role, x, z, rayon, Y_FOND, NOIR, 1);
  arc(p, role, x, z, rayon, rayon, 0, 2 * Math.PI, COTES, Y_TRAIT, rayon * 0.16, couleur, eclat * (appuye ? 2 : 1));
  const touche = rayon * (TOUCHE - (appuye ? ENFONCEE : 0));
  rond(p, role, x, z, touche, Y_TRAIT, melanger(couleur, BLANC, appuye ? 0.95 : 0.45), eclat * (appuye ? 2.2 : 0.9));
}

/** Les deux rails d'un morceau de Zone, de `z0` à `z1`. */
export function traitsDesRails(lane: Lane, x: number, z0: number, z1: number, largeur: number, couleur: ThemeColor, eclat: number, sortie: Trait[]): void {
  for (const cote of [-1, 1]) {
    const bord = x + (cote * largeur) / 2;
    trait({ lane, sortie }, "zone", { x: bord, z: z0 }, { x: bord, z: z1 }, Y_RAIL, 0.035, couleur, eclat);
  }
}

/** Le geste de la Zone, à l'instant `t` des animations. */
export function traitsDuGeste(zone: GesteDeZone, gestes: Gestes, couleur: ThemeColor, eclat: number, t: number, calme: boolean, sortie: Trait[]): void {
  const p: Pinceau = { lane: zone.lane, sortie };
  const { x, z } = zone;
  const appuye = zone.posee && (gestes.boutons & BITS[zone.lane]) !== 0;
  if (zone.kind === "sample") {
    if (!zone.posee && !calme) {
      const k = (t * ONDES_S) % 1;
      arc(p, "bouton", x, z, RAYON_BOUTON + 0.35 * k, RAYON_BOUTON + 0.35 * k, 0, 2 * Math.PI, COTES, Y_TRAIT, 0.025, couleur, eclat * 0.7 * (1 - k));
    }
    bouton(p, "bouton", x, z, RAYON_BOUTON, appuye, couleur, eclat);
  } else if (zone.kind === "scratch") {
    disque(p, x, z, appuye, zone.lane === "blue" ? gestes.decks.blue : gestes.decks.green, couleur, eclat);
  } else {
    cadran(p, zone, gestes.effet, couleur, eclat);
  }
}

/** Un disque vu de dessus : ses sillons, son bouton central, et un repère qui tourne comme le
 * plateau que tient le joueur. */
function disque(p: Pinceau, x: number, z: number, appuye: boolean, deck: number, couleur: ThemeColor, eclat: number): void {
  rond(p, "disque", x, z, RAYON_DISQUE, Y_FOND, NOIR, 1);
  arc(p, "disque", x, z, RAYON_DISQUE, RAYON_DISQUE, 0, 2 * Math.PI, COTES, Y_TRAIT, 0.06, couleur, eclat * 1.3);
  for (const part of SILLONS) {
    arc(p, "disque", x, z, RAYON_DISQUE * part, RAYON_DISQUE * part, 0, 2 * Math.PI, COTES, Y_TRAIT, 0.02, couleur, eclat * 0.35);
  }
  // En avant, le plateau tourne dans le sens des aiguilles d'une montre.
  const angle = Math.PI / 2 - ((deck / 48_000) * TOURS_PAR_SECONDE * 2 * Math.PI);
  const point = (part: number): WirePoint => ({ x: x + Math.cos(angle) * RAYON_DISQUE * part, z: z + Math.sin(angle) * RAYON_DISQUE * part });
  trait(p, "aiguille", point(0.42), point(0.95), Y_AIGUILLE, 0.08, BLANC, eclat * 1.7, false);
  bouton(p, "disque", x, z, RAYON_CENTRE, appuye, couleur, eclat);
}

/** Un demi-cadran couché : gradué, rempli de 0 à la valeur `effet`, où pointe son aiguille. */
function cadran(p: Pinceau, { x, z, lane, largeur, posee }: GesteDeZone, effet: number, couleur: ThemeColor, eclat: number): void {
  const rx = lane === "all" ? largeur / 2 : RAYON_CADRAN;
  const rz = lane === "all" ? rx * APLATI : HAUTEUR_CADRAN;
  const point = (valeur: number, part: number): WirePoint => {
    const angle = Math.PI * (1 - valeur);
    return { x: x + Math.cos(angle) * rx * part, z: z + Math.sin(angle) * rz * part };
  };
  arc(p, "cadran", x, z, rx, rz, Math.PI, 0, COTES_CADRAN, Y_FOND, 0.05, couleur, eclat * 0.35);
  for (let i = 0; i <= GRADUATIONS; i++) {
    trait(p, "cadran", point(i / GRADUATIONS, 0.88), point(i / GRADUATIONS, 1), Y_FOND, 0.03, couleur, eclat * 0.6);
  }
  if (!posee) {
    return;
  }
  for (let i = 0; i < COTES_CADRAN; i++) {
    // Le côté où tombe la valeur s'allume en proportion.
    const part = Math.min(1, Math.max(0, effet * COTES_CADRAN - i));
    if (part > 0) {
      trait(p, "cadran", point(i / COTES_CADRAN, 1), point((i + part) / COTES_CADRAN, 1), Y_TRAIT, 0.1, couleur, eclat * 1.4);
    }
  }
  trait(p, "aiguille", point(effet, 0.72), point(effet, 1.06), Y_AIGUILLE, 0.1, BLANC, eclat * 1.8, false);
}
