// Matériaux néon du style de M8 (ADR 0011), recréés dans Three.js à partir de la palette du Thème :
// le portage de NeonMaterial et NeonSlots (Unity). Un matériau néon est une surface sombre teintée
// de sa couleur, qui émet cette couleur multipliée par une intensité ; au-delà du seuil du bloom
// (bloom.ts), elle brille.
//
// Les couleurs sont en composantes linéaires de 0 à 1, comme celles du Thème : Color.setRGB les
// prend telles quelles dans l'espace de travail linéaire de Three.js.

import { Color, Mesh, MeshStandardMaterial, type Object3D } from "three";
import { comprimable } from "./toile";

/**
 * Slot de matériau d'un asset du highway (docs/art/notes.md §1.2), nommé comme MaterialSlot de
 * src/highway/note-slots.ts (#269), sans "none" : les matériaux M_Body, M_Edge, M_Core et M_Fill.
 */
export type Slot = "body" | "edge" | "core" | "fill";

/** Couleur du Thème, linéaire. */
export interface Couleur {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** Peinture d'un slot : couleur, intensité d'émission et opacité (SlotPaint de NoteSlots). */
export interface Peinture {
  readonly color: Couleur;
  readonly emission: number;
  readonly alpha: number;
}

/** Part de la couleur gardée dans la surface, sous l'émission. */
export const SURFACE = 0.15;

/**
 * Surface mate : une surface brillante refléterait l'environnement sur les grandes faces sombres
 * (corps des Notes, plaques), qui viraient au gris dans Unity.
 */
export const RUGOSITE = 0.9;

/** Nom du matériau repère de chaque slot dans les assets. */
export const MATERIAU_DU_SLOT: Readonly<Record<Slot, string>> = { body: "M_Body", edge: "M_Edge", core: "M_Core", fill: "M_Fill" };

/** Slot désigné par un nom de matériau, « M_Edge » ou « M_Edge.001 » (doublon Blender) ; null sinon. */
export function slotDuMateriau(nom: string): Slot | null {
  const racine = nom.split(/[. ]/, 1)[0];
  const slots = Object.keys(MATERIAU_DU_SLOT) as Slot[];
  return slots.find((s) => MATERIAU_DU_SLOT[s] === racine) ?? null;
}

/** Matériau néon opaque. */
export function creerNeon(couleur: Couleur, eclat: number): MeshStandardMaterial {
  const materiau = comprimable(new MeshStandardMaterial({ name: "M_Neon", roughness: RUGOSITE, metalness: 0 }));
  peindreNeon(materiau, couleur, eclat);
  return materiau;
}

/** Matériau néon translucide (slot M_Fill), mélangé par son opacité, sans écrire la profondeur. */
export function creerNeonTransparent(couleur: Couleur, eclat: number, alpha: number): MeshStandardMaterial {
  const materiau = creerNeon(couleur, eclat);
  materiau.transparent = true;
  materiau.depthWrite = false;
  peindreNeon(materiau, couleur, eclat, alpha);
  return materiau;
}

/** Change la couleur, l'intensité et l'opacité d'un matériau néon. */
export function peindreNeon(materiau: MeshStandardMaterial, couleur: Couleur, eclat: number, alpha = 1): void {
  materiau.color.setRGB(couleur.r * SURFACE, couleur.g * SURFACE, couleur.b * SURFACE);
  materiau.emissive.setRGB(couleur.r, couleur.g, couleur.b);
  materiau.emissiveIntensity = eclat;
  materiau.opacity = alpha;
}

const NOIR = new Color(0, 0, 0);

/**
 * Matériaux d'un objet, par slot : M_Body, M_Edge, M_Core et M_Fill d'un asset néon, et un matériau repère,
 * peint d'un bloc, pour les matériaux sans slot (icônes, rayures...). Chaque objet a les siens :
 * chacun garde sa couleur.
 */
export class SlotsNeon {
  readonly #slots = new Map<Slot, MeshStandardMaterial>();

  /** Matériau des parties sans slot. */
  readonly repere = creerNeon({ r: 1, g: 1, b: 1 }, 0);

  private constructor() {}

  /** Remplace chaque matériau de l'objet par celui de son slot, ou par le repère. */
  static equiper(objet: Object3D): SlotsNeon {
    const slots = new SlotsNeon();
    objet.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.material = Array.isArray(o.material)
        ? o.material.map((m) => slots.#pour(m.name))
        : slots.#pour(o.material.name);
    });
    return slots;
  }

  get aDesSlots(): boolean {
    return this.#slots.size > 0;
  }

  /** Matériau du slot, s'il est présent sur l'objet. */
  materiau(slot: Slot): MeshStandardMaterial | undefined {
    return this.#slots.get(slot);
  }

  /**
   * Peint chaque slot de sa peinture, et les parties sans slot de `repere`. La scène y passe
   * `(slot) => paint(slot, jeton, theme, look, mood)` de src/highway/note-slots.ts.
   */
  peindre(peinture: (slot: Slot) => Peinture, repere: Peinture): void {
    peindreNeon(this.repere, repere.color, repere.emission, repere.alpha);
    for (const [slot, materiau] of this.#slots) {
      const p = peinture(slot);
      if (slot === "body") {
        // Le corps garde sa teinte sombre : pas de couleur de Lane, pas d'émission.
        materiau.color.setRGB(p.color.r, p.color.g, p.color.b);
        materiau.emissive.copy(NOIR);
        materiau.opacity = 1;
      } else {
        peindreNeon(materiau, p.color, p.emission, p.alpha);
      }
    }
  }

  #pour(nom: string): MeshStandardMaterial {
    const slot = slotDuMateriau(nom);
    if (slot === null) return this.repere;
    let materiau = this.#slots.get(slot);
    if (!materiau) {
      const blanc = { r: 1, g: 1, b: 1 };
      materiau = slot === "fill" ? creerNeonTransparent(blanc, 0, 1) : creerNeon(blanc, 0);
      materiau.name = MATERIAU_DU_SLOT[slot];
      this.#slots.set(slot, materiau);
    }
    return materiau;
  }
}
