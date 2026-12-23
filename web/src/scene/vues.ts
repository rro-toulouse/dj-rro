// Vues de la scène de jeu (PRD M14, ticket 3 ; ADR 0022) : elles appliquent aux objets de Three.js
// ce que la logique a calculé (les assets et les traits du plan du highway), sans rien calculer
// elles-mêmes.

import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, type Object3D } from "three";
import { SlotsNeon, type Peinture } from "../art/neon";
import { comprimable } from "../art/toile";
import * as NoteSlots from "../highway/note-slots";
import type { Theme } from "../highway/theme";
import type { Placement } from "./plan-highway";
import { appliquerPose } from "./repere";
import { ELARGI, type Trait } from "./traits";

/** Une copie neuve de l'asset `nom` (SM_NoteTap...), ses maillages gardant leurs matériaux repères. */
export type FournirAsset = (nom: string) => Object3D;

interface Instance {
  objet: Object3D;
  slots: SlotsNeon;
}

/** Le highway : un pool d'objets par asset, posés et peints à chaque frame d'après le plan. */
export class VueHighway {
  readonly racine = new Group();
  private readonly pools = new Map<string, Instance[]>();
  private readonly utilises = new Map<string, number>();

  constructor(
    private readonly fournir: FournirAsset,
    private readonly theme: Theme,
  ) {
    this.racine.name = "Highway";
  }

  appliquer(placements: readonly Placement[]): void {
    this.utilises.clear();
    for (const p of placements) {
      const rang = this.utilises.get(p.asset) ?? 0;
      this.utilises.set(p.asset, rang + 1);
      const { objet, slots } = this.instance(p.asset, rang);
      objet.visible = true;
      appliquerPose(p.pose, objet);
      const repere: Peinture = { color: p.legacy, emission: p.legacyGlow, alpha: 1 };
      slots.peindre(p.slots ? (slot) => NoteSlots.paint(slot, p.token, this.theme, p.look, p.mood) : () => repere, repere);
    }
    for (const [asset, pool] of this.pools) {
      for (let i = this.utilises.get(asset) ?? 0; i < pool.length; i++) {
        pool[i].objet.visible = false;
      }
    }
  }

  /** Les objets visibles de l'asset `nom`, dans l'ordre du plan. */
  visibles(nom: string): Object3D[] {
    return (this.pools.get(nom) ?? []).map((i) => i.objet).filter((o) => o.visible);
  }

  private instance(asset: string, rang: number): Instance {
    let pool = this.pools.get(asset);
    if (!pool) {
      pool = [];
      this.pools.set(asset, pool);
    }
    while (pool.length <= rang) {
      const objet = this.fournir(asset);
      this.racine.add(objet);
      pool.push({ objet, slots: SlotsNeon.equiper(objet) });
    }
    return pool[rang];
  }
}

/** Compte les Notes rendues (mode test, CA-2 au ticket 6) : chaque Note qui entre dans le highway,
 * une fois par passage. */
export class CompteurNotes {
  private _total = 0;
  private precedentes = new Set<number>();

  get total(): number {
    return this._total;
  }

  /** Les Notes rendues à cette frame. */
  frame(notes: readonly number[]): void {
    const actuelles = new Set(notes);
    for (const n of actuelles) {
      if (!this.precedentes.has(n)) {
        this._total++;
      }
    }
    this.precedentes = actuelles;
  }
}

/** Sommets d'un trait : deux triangles. */
const SOMMETS = 6;
/** Les traits du highway (Fils, ligne de frappe, anneaux, lignes de temps), en un seul maillage de
 * bandes, leur couleur multipliée par leur éclat : au-delà du seuil du bloom, elles
 * brillent. */
export class VueTraits {
  readonly maillage: Mesh<BufferGeometry, MeshBasicMaterial>;
  private capacite = 0;

  constructor(couche = 0) {
    this.maillage = new Mesh(new BufferGeometry(), comprimable(new MeshBasicMaterial({ vertexColors: true, side: DoubleSide })));
    this.maillage.name = "Traits";
    this.maillage.layers.set(couche);
    // Les sommets changent à chaque frame : sa sphère englobante serait fausse.
    this.maillage.frustumCulled = false;
  }

  appliquer(traits: readonly Trait[]): void {
    const geometrie = this.maillage.geometry;
    if (traits.length > this.capacite) {
      this.capacite = Math.max(1024, 2 * traits.length);
      geometrie.dispose();
      geometrie.setAttribute("position", new BufferAttribute(new Float32Array(this.capacite * SOMMETS * 3), 3));
      geometrie.setAttribute("color", new BufferAttribute(new Float32Array(this.capacite * SOMMETS * 3), 3));
    }
    geometrie.setDrawRange(0, traits.length * SOMMETS);
    if (this.capacite === 0) {
      return;
    }
    const positions = geometrie.getAttribute("position") as BufferAttribute;
    const couleurs = geometrie.getAttribute("color") as BufferAttribute;
    let sommet = 0;
    for (const { a, b, y, yb = y, largeur, couleur, eclat, raccord, debout, travers } of traits) {
      const longueur = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const [ux, uz] = [(b.x - a.x) / longueur, (b.z - a.z) / longueur];
      const bout = raccord ? largeur / 2 : 0;
      const [ax, az, bx, bz] = [a.x - ux * bout, a.z - uz * bout, b.x + ux * bout, b.z + uz * bout];
      const da = (largeur + ELARGI * Math.max(0, a.z)) / 2;
      const db = (largeur + ELARGI * Math.max(0, b.z)) / 2;
      // Repère de Unity vers celui de Three.js : Z retourné (repere.ts).
      const coins = travers
        ? [
            [a.x - travers.a.x, y - travers.a.y, a.z - travers.a.z],
            [a.x + travers.a.x, y + travers.a.y, a.z + travers.a.z],
            [b.x + travers.b.x, yb + travers.b.y, b.z + travers.b.z],
            [b.x - travers.b.x, yb - travers.b.y, b.z - travers.b.z],
          ]
        : debout
        ? [
            [ax, y - da, az],
            [ax, y + da, az],
            [bx, yb + db, bz],
            [bx, yb - db, bz],
          ]
        : [
            [ax - uz * da, y, az + ux * da],
            [ax + uz * da, y, az - ux * da],
            [bx + uz * db, yb, bz - ux * db],
            [bx - uz * db, yb, bz + ux * db],
          ];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        positions.setXYZ(sommet, coins[i][0], coins[i][1], -coins[i][2]);
        couleurs.setXYZ(sommet, couleur.r * eclat, couleur.g * eclat, couleur.b * eclat);
        sommet++;
      }
    }
    positions.needsUpdate = true;
    couleurs.needsUpdate = true;
  }
}
