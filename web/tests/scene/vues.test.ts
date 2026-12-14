// Vues de la scène (PRD M14, ticket 3) : le plan du highway, l'état de la platine et l'accent du
// décor appliqués aux objets de Three.js. Vérifié sur le graphe de scène, sans rendu WebGL.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import { lireAsset } from "../../src/art/assets";
import { Theme, ThemeColor } from "../../src/highway/theme";
import type { TurntableVisualState } from "../../src/highway/turntable-visual";
import { PlanHighway, type Placement } from "../../src/scene/plan-highway";
import { posePoint } from "../../src/scene/pose";
import { CompteurNotes, VueDecor, VueHighway, VuePlatine } from "../../src/scene/vues";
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
    vue.appliquer([placement("SM_HitLine", 0, 0, { slots: false, legacy: blanc, legacyGlow: 2 })]);

    const m = arete(vue.visibles("SM_HitLine")[0]);
    expect(m.emissive.g).toBe(1);
    expect(m.emissiveIntensity).toBe(2);
  });

  it("applique le plan d'une Timeline : une Note, les fils, la ligne de frappe", () => {
    const vue = new VueHighway(asset, neon);
    const plan = new PlanHighway([note("tap", 11 * T, 11 * T)], [], neon).composer(10 * T, 0, 0, null, 0);
    vue.appliquer(plan.placements);

    expect(vue.visibles("SM_NoteTap").length).toBe(1);
    expect(vue.visibles("SM_WireSegment").length).toBe(2);
    expect(vue.visibles("SM_HitLine").length).toBe(1);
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

const PIECES = [
  "Body",
  "CrossfaderSlot",
  "Jog",
  "JogMarker",
  "Crossfader",
  "Dial",
  "DialMarker",
  "Button_Green",
  "Button_Red",
  "Button_Blue",
  "Button_Euphoria",
];

function platine(): Group {
  const g = new Group();
  for (const nom of PIECES) {
    g.add(maillage(nom, `M_Turntable_${nom}`));
  }
  return g;
}

const ETAT: TurntableVisualState = {
  jogDegrees: 0,
  green: false,
  red: false,
  blue: false,
  euphoria: false,
  crossfaderPosition: 0,
  dialDegrees: 0,
};

const materiau = (objet: Object3D) => (objet as Mesh).material as MeshStandardMaterial;

describe("VuePlatine", () => {
  it("pose la platine devant la ligne de frappe, inclinée vers le joueur", () => {
    const vue = new VuePlatine(platine(), neon);
    expect(vue.racine.position.toArray()).toEqual([0, -0.25, 0.3]);
    // Le haut de la platine penche vers le joueur (+Z dans Three.js).
    const haut = new Vector3(0, 1, 0).applyQuaternion(vue.racine.quaternion);
    expect(haut.z).toBeGreaterThan(0.5);
  });

  it("tourne le jog et le dial, glisse le Crossfader et allume les boutons appuyés", () => {
    const modele = platine();
    const vue = new VuePlatine(modele, neon);
    const jog = modele.getObjectByName("Jog")!;
    const crossfader = () => modele.getObjectByName("Crossfader")!.getWorldPosition(new Vector3()).x;
    vue.appliquer(ETAT);
    vue.racine.updateWorldMatrix(true, true);
    const repos = jog.getWorldQuaternion(new Quaternion());
    const centre = crossfader();

    vue.appliquer({ ...ETAT, jogDegrees: 90, crossfaderPosition: 1, dialDegrees: -135, green: true });
    vue.racine.updateWorldMatrix(true, true);
    // Sens horaire vu de dessus : l'avant du jog (vers le fond) passe à droite du joueur.
    const tour = jog.getWorldQuaternion(new Quaternion()).multiply(repos.invert());
    const haut = new Vector3(0, 1, 0).applyQuaternion(vue.racine.quaternion);
    const avant = new Vector3(0, 0, -1).applyQuaternion(vue.racine.quaternion);
    const droite = new Vector3().crossVectors(avant, haut);
    expect(avant.applyQuaternion(tour).dot(droite)).toBeCloseTo(1, 6);
    expect(crossfader() - centre).toBeCloseTo(0.2, 6);
    expect(materiau(modele.getObjectByName("Button_Green")!).emissiveIntensity).toBe(2.2);
    expect(materiau(modele.getObjectByName("Button_Red")!).emissiveIntensity).toBe(0.15);

    vue.appliquer(ETAT);
    vue.racine.updateWorldMatrix(true, true);
    expect(materiau(modele.getObjectByName("Button_Green")!).emissiveIntensity).toBe(0.15);
    expect(crossfader()).toBeCloseTo(centre, 6);
  });
});

async function glb(chemin: string): Promise<Object3D> {
  const octets = readFileSync(fileURLToPath(new URL(`../../public/art/${chemin}.glb`, import.meta.url)));
  return lireAsset(octets.buffer.slice(octets.byteOffset, octets.byteOffset + octets.byteLength));
}

function monde(modele: Object3D, nom: string): Vector3 {
  modele.updateWorldMatrix(true, true);
  return modele.getObjectByName(nom)!.getWorldPosition(new Vector3());
}

// SM_Turntable et SM_Booth sont écrits dans le repère natif de Blender, et non en points de Unity
// comme les assets du highway : les vues les remettent face au joueur.
describe("orientation de la platine et du décor exportés", () => {
  it("la platine a son jog à gauche, ses boutons Green à Blue de gauche à droite, l'Euphoria au fond", async () => {
    const modele = await glb("Turntable/SM_Turntable");
    const vue = new VuePlatine(modele, neon);
    vue.appliquer(ETAT);

    expect(monde(modele, "Jog").x).toBeLessThan(0);
    expect(monde(modele, "Button_Green").x).toBeLessThan(monde(modele, "Button_Blue").x);
    expect(monde(modele, "Button_Euphoria").z).toBeLessThan(monde(modele, "Crossfader").z);

    // Le Crossfader glisse vers la droite du joueur pour aller vers Blue.
    const centre = monde(modele, "Crossfader").x;
    vue.appliquer({ ...ETAT, crossfaderPosition: 1 });
    expect(monde(modele, "Crossfader").x).toBeCloseTo(centre + 0.2, 6);
  });

  it("le décor a son arche au-delà du bout du highway, et l'enceinte L à gauche", async () => {
    const modele = await glb("Booth/SM_Booth");
    new VueDecor(modele, neon);

    expect(monde(modele, "Dark_TrussBeam").z).toBeCloseTo(-24, 3);
    expect(monde(modele, "Dark_Speaker_L").x).toBeLessThan(0);
  });
});

describe("VueDecor", () => {
  it("allume les pièces Neon_ à l'accent du thème, plus fort pour les spots, et assombrit les autres", () => {
    const modele = new Group();
    modele.add(maillage("Dark_Floor", "M_Booth_Dark"), maillage("Neon_Column_L0", "M_Booth_Neon"), maillage("Neon_Spot_0", "M_Booth_Neon.1"));
    const vue = new VueDecor(modele, neon);

    const colonne = materiau(modele.getObjectByName("Neon_Column_L0")!);
    expect(colonne.emissive.b).toBeCloseTo(neon.accent.b, 6);
    expect(colonne.emissiveIntensity).toBe(1.4);
    expect(materiau(modele.getObjectByName("Neon_Spot_0")!).emissiveIntensity).toBe(3);
    expect(materiau(modele.getObjectByName("Dark_Floor")!).emissiveIntensity).toBe(0.02);

    vue.accent(neon.euphoriaColor);
    expect(colonne.emissive.g).toBeCloseTo(neon.euphoriaColor.g, 6);
    expect(colonne.emissiveIntensity).toBe(1.4);
  });
});
