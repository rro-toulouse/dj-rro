// Vues de la scène (PRD M14, ticket 3) : les assets et les traits du plan du highway appliqués aux
// objets de Three.js. Vérifié sur le graphe de scène, sans rendu WebGL.

import { BoxGeometry, Group, Mesh, MeshStandardMaterial, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import { Theme, ThemeColor } from "../../src/highway/theme";
import { PlanHighway, type Placement } from "../../src/scene/plan-highway";
import { posePoint } from "../../src/scene/pose";
import type { Trait } from "../../src/scene/traits";
import { CompteurNotes, VueHighway, VueTraits } from "../../src/scene/vues";
import { note, T } from "../highway/aide";

const neon = Theme.NEON;

function maillage(nom: string, materiau: string): Mesh {
  const m = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ name: materiau }));
  m.name = nom;
  return m;
}

/** Un asset néon factice : un corps et des arêtes. */
function asset(nom: string): Object3D {
  const g = new Group();
  g.name = nom;
  g.add(maillage(`${nom}_corps`, "M_Body"), maillage(`${nom}_aretes`, "M_Edge.001"));
  return g;
}

function arete(objet: Object3D): MeshStandardMaterial {
  return (objet.getObjectByName(`${objet.name}_aretes`) as Mesh).material as MeshStandardMaterial;
}

function placement(asset: string, x: number, z: number, o: Partial<Placement> = {}): Placement {
  return {
    asset,
    role: "note",
    index: 0,
    pose: posePoint(x, 0, z),
    slots: true,
    token: neon.green,
    look: { visible: true, glow: 1, missed: false },
    mood: "normal",
    legacy: neon.green,
    legacyGlow: 1,
    ...o,
  };
}

describe("VueHighway", () => {
  it("pose chaque asset du plan, retourné en Z pour Three.js, et peint ses arêtes du jeton", () => {
    const vue = new VueHighway(asset, neon);
    vue.appliquer([placement("SM_NoteTap", -1, 4)]);

    const [objet] = vue.visibles("SM_NoteTap");
    expect(objet.position.toArray()).toEqual([-1, 0, -4]);
    const m = arete(objet);
    expect(m.emissive.r).toBeCloseTo(neon.green.r, 6);
    expect(m.emissiveIntensity).toBe(neon.noteGlow);
  });

  it("réutilise ses objets d'une frame à l'autre et masque ceux qui ne servent plus", () => {
    const crees: string[] = [];
    const vue = new VueHighway((nom) => (crees.push(nom), asset(nom)), neon);
    vue.appliquer([placement("SM_NoteTap", 0, 1), placement("SM_NoteTap", 0, 2)]);
    vue.appliquer([placement("SM_NoteTap", 0, 3)]);

    expect(crees).toEqual(["SM_NoteTap", "SM_NoteTap"]);
    expect(vue.visibles("SM_NoteTap").map((o) => o.position.z)).toEqual([-3]);
    expect(vue.racine.children.length).toBe(2);
  });

  it("peint d'un bloc un objet sans slots", () => {
    const vue = new VueHighway(asset, neon);
    const blanc = new ThemeColor(1, 1, 1);
    vue.appliquer([placement("SM_IconCentre", 0, 0, { slots: false, legacy: blanc, legacyGlow: 2 })]);

    const m = arete(vue.visibles("SM_IconCentre")[0]);
    expect(m.emissive.g).toBe(1);
    expect(m.emissiveIntensity).toBe(2);
  });

  it("applique le plan d'une Timeline : une Note et le marqueur du Crossfader", () => {
    const vue = new VueHighway(asset, neon);
    const plan = new PlanHighway([note("tap", 11 * T, 11 * T)], [], neon).composer(10 * T, 0, 0, null, 0);
    vue.appliquer(plan.placements);

    expect(vue.visibles("SM_NoteTap").length).toBe(1);
    expect(vue.visibles("SM_Crossfader").length).toBe(1);
  });
});

describe("CompteurNotes", () => {
  it("compte chaque Note qui entre dans le highway, une fois par passage", () => {
    const compteur = new CompteurNotes();
    compteur.frame([0]);
    compteur.frame([0, 1]);
    compteur.frame([1]);
    expect(compteur.total).toBe(2);
    // La boucle repart : la Note 0 revient.
    compteur.frame([0]);
    expect(compteur.total).toBe(3);
  });
});

describe("VueTraits", () => {
  const trait = (o: Partial<Trait> = {}): Trait => ({
    role: "fil",
    lane: "green",
    a: { x: -1, z: 0 },
    b: { x: -1, z: 10 },
    y: 0,
    largeur: 0.1,
    couleur: new ThemeColor(0.5, 0.25, 0),
    eclat: 2,
    raccord: false,
    ...o,
  });
  const sommets = (vue: VueTraits) => {
    const g = vue.maillage.geometry;
    const p = g.getAttribute("position");
    return Array.from({ length: g.drawRange.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)]);
  };

  it("dessine une bande plate par trait, Z retourné pour Three.js, un peu élargie au loin", () => {
    const vue = new VueTraits();
    vue.appliquer([trait()]);

    const xs = sommets(vue).map(([x]) => x);
    const zs = sommets(vue).map(([, , z]) => z);
    expect(xs.length).toBe(6);
    expect([Math.min(...zs), Math.max(...zs)]).toEqual([-10, expect.closeTo(0)]);
    expect(Math.min(...xs)).toBeCloseTo(-1.06);
    expect(Math.max(...xs)).toBeCloseTo(-0.94);
  });

  it("dresse un trait debout face à la caméra : son épaisseur est en hauteur", () => {
    const vue = new VueTraits();
    vue.appliquer([trait({ a: { x: 0, z: 10 }, b: { x: 1, z: 10 }, debout: true })]);

    const ys = sommets(vue).map(([, y]) => y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(0.12);
    expect(new Set(sommets(vue).map(([, , z]) => z))).toEqual(new Set([-10]));
  });

  it("peint chaque sommet de la couleur multipliée par l'éclat", () => {
    const vue = new VueTraits();
    vue.appliquer([trait()]);

    const c = vue.maillage.geometry.getAttribute("color");
    expect([c.getX(5), c.getY(5), c.getZ(5)]).toEqual([1, 0.5, 0]);
  });

  it("prolonge un trait à raccord d'une demi-largeur, et ne dessine que les traits de la frame", () => {
    const vue = new VueTraits();
    vue.appliquer([trait({ raccord: true }), trait()]);
    expect(Math.min(...sommets(vue).map(([, , z]) => z))).toBeCloseTo(-10.05);

    vue.appliquer([]);
    expect(sommets(vue)).toEqual([]);
  });
});
