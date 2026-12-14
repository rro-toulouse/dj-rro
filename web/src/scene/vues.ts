// Vues de la scène de jeu (PRD M14, ticket 3), portées de HighwayView, TurntableView et DecorView
// (Unity, PRD M8 et M9) : elles appliquent aux objets de Three.js ce que la logique a calculé (plan
// du highway, état de la platine, accent du décor), sans rien calculer elles-mêmes.

import { Group, Mesh, type MeshStandardMaterial, type Object3D } from "three";
import { creerNeon, peindreNeon, SlotsNeon, type Couleur, type Peinture } from "../art/neon";
import * as NoteSlots from "../highway/note-slots";
import type { Theme } from "../highway/theme";
import type { TurntableVisualState } from "../highway/turntable-visual";
import type { Placement } from "./plan-highway";
import { appliquerPose, euler, type Pose } from "./repere";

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

/**
 * SM_Turntable et SM_Booth sont écrits dans le repère natif de Blender (X à droite, +Y vers le
 * fond), et non en points de Unity (rro_bpy) comme les assets du highway : le demi-tour de
 * build_asset.py les laisse tournés de 180° autour de la verticale dans Three.js. Ils sont posés
 * dans un groupe qui les remet face au joueur.
 */
function remettreFace(modele: Object3D): Group {
  const groupe = new Group();
  groupe.name = `${modele.name || "modèle"} (face au joueur)`;
  groupe.quaternion.copy(euler(0, 180, 0));
  groupe.add(modele);
  return groupe;
}

const POSE_PLATINE: Pose = { position: { x: 0, y: -0.25, z: -0.3 }, rotation: euler(-35, 0, 0), scale: { x: 1, y: 1, z: 1 } };
/** Course du Crossfader dans sa fente, de part et d'autre du centre, en mètres. */
const COURSE_CROSSFADER = 0.2;
/** Émission des boutons éteints et allumés. */
const ETEINT = 0.15;
const ALLUME = 2.2;
const CORPS: Couleur = { r: 0.12, g: 0.12, b: 0.16 };
const NOIR: Couleur = { r: 0, g: 0, b: 0 };
const BLANC: Couleur = { r: 1, g: 1, b: 1 };

/** La platine 3D (SM_Turntable), sous la ligne de frappe, animée par l'état tiré du snapshot. */
export class VuePlatine {
  readonly racine = new Group();
  private readonly jog: Object3D;
  private readonly dial: Object3D;
  private readonly crossfader: Object3D;
  private readonly jogBase;
  private readonly dialBase;
  private readonly crossfaderX: number;
  private readonly boutons: { materiau: MeshStandardMaterial; couleur: Couleur; cle: "green" | "red" | "blue" | "euphoria" }[];

  constructor(modele: Object3D, theme: Theme) {
    this.racine.name = "Platine";
    this.racine.add(remettreFace(modele));
    appliquerPose(POSE_PLATINE, this.racine);
    const piece = (nom: string) => {
      const o = modele.getObjectByName(nom);
      if (!o) throw new Error(`part ${nom} not found in SM_Turntable`);
      return o;
    };
    const peindre = (nom: string, couleur: Couleur, eclat: number) => {
      const materiau = creerNeon(couleur, eclat);
      const o = piece(nom);
      if (o instanceof Mesh) o.material = materiau;
      return materiau;
    };
    peindre("Body", CORPS, 0.05);
    peindre("CrossfaderSlot", NOIR, 0);
    peindre("Jog", BLANC, 0.12);
    peindre("JogMarker", BLANC, ALLUME);
    peindre("Crossfader", BLANC, 1.4);
    peindre("Dial", BLANC, 0.12);
    peindre("DialMarker", BLANC, ALLUME);
    this.boutons = (
      [
        ["Button_Green", theme.green, "green"],
        ["Button_Red", theme.red, "red"],
        ["Button_Blue", theme.blue, "blue"],
        ["Button_Euphoria", theme.euphoriaColor, "euphoria"],
      ] as const
    ).map(([nom, couleur, cle]) => ({ materiau: peindre(nom, couleur, ETEINT), couleur, cle }));
    this.jog = piece("Jog");
    this.dial = piece("Dial");
    this.crossfader = piece("Crossfader");
    this.jogBase = this.jog.quaternion.clone();
    this.dialBase = this.dial.quaternion.clone();
    this.crossfaderX = this.crossfader.position.x;
  }

  appliquer(etat: TurntableVisualState): void {
    // Autour de l'axe vertical de la pièce, + = horaire vu de dessus : −Y dans Three.js.
    this.jog.quaternion.copy(this.jogBase).multiply(euler(0, -etat.jogDegrees, 0));
    this.dial.quaternion.copy(this.dialBase).multiply(euler(0, -etat.dialDegrees, 0));
    // Retourné par remettreFace : la droite du joueur est le −X du modèle.
    this.crossfader.position.x = this.crossfaderX - etat.crossfaderPosition * COURSE_CROSSFADER;
    for (const b of this.boutons) {
      peindreNeon(b.materiau, b.couleur, etat[b.cle] ? ALLUME : ETEINT);
    }
  }
}

const SOMBRE: Couleur = { r: 0.08, g: 0.08, b: 0.11 };
/** Émission des surfaces sombres et des pièces lumineuses, les spots plus fort. */
const ECLAT_SOMBRE = 0.02;
const ECLAT_NEON = 1.4;
const ECLAT_SPOT = 3;

/** Le décor (SM_Booth) : les pièces Neon_ brillent à l'accent du thème, les autres sont sombres. */
export class VueDecor {
  readonly racine = new Group();
  private readonly neons: { materiau: MeshStandardMaterial; eclat: number }[] = [];

  constructor(modele: Object3D, theme: Theme) {
    this.racine.name = "Décor";
    this.racine.add(remettreFace(modele));
    const sombre = creerNeon(SOMBRE, ECLAT_SOMBRE);
    modele.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      if (o.name.startsWith("Neon_")) {
        const eclat = o.name.startsWith("Neon_Spot") ? ECLAT_SPOT : ECLAT_NEON;
        const materiau = creerNeon(theme.accent, eclat);
        o.material = materiau;
        this.neons.push({ materiau, eclat });
      } else {
        o.material = sombre;
      }
    });
  }

  /** Couleur d'accent des pièces lumineuses. */
  accent(couleur: Couleur): void {
    for (const { materiau, eclat } of this.neons) {
      peindreNeon(materiau, couleur, eclat);
    }
  }
}
