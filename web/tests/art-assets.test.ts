// Assets exportés par tools/build-art.ps1 dans public/art (ADR 0011, PRD M14 ticket 2, #270) : chaque
// module de tools/blender/assets/ a son .glb, qui se charge dans Three.js avec les maillages et les
// slots de matériau attendus, orienté pour Three.js et commité sans LFS.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Box3, Mesh, Vector3, type Material, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import { cheminAsset, lireAsset } from "../src/art/assets";

const RACINE = fileURLToPath(new URL("../..", import.meta.url));
const PUBLIC = join(RACINE, "web", "public");
const SCRIPTS = join(RACINE, "tools", "blender", "assets");

/** CATEGORY et NAME de chaque script d'asset. */
const MODULES = readdirSync(SCRIPTS)
  .filter((f) => f.endsWith(".py"))
  .map((f) => {
    const source = readFileSync(join(SCRIPTS, f), "utf8");
    const categorie = /^CATEGORY = "(\w+)"/m.exec(source)?.[1];
    const nom = /^NAME = "(\w+)"/m.exec(source)?.[1];
    if (!categorie || !nom) throw new Error(`${f} : CATEGORY ou NAME introuvable`);
    return { script: f, categorie, nom };
  });

function fichier(categorie: string, nom: string): string {
  return join(PUBLIC, "art", categorie, `${nom}.glb`);
}

async function charger(categorie: string, nom: string): Promise<Object3D> {
  const octets = readFileSync(fichier(categorie, nom));
  return lireAsset(octets.buffer.slice(octets.byteOffset, octets.byteOffset + octets.byteLength));
}

function maillages(objet: Object3D): Mesh[] {
  const liste: Mesh[] = [];
  objet.traverse((o) => {
    if (o instanceof Mesh) liste.push(o);
  });
  return liste;
}

function materiaux(objet: Object3D): Material[] {
  return maillages(objet).flatMap((m) => (Array.isArray(m.material) ? m.material : [m.material]));
}

const CORPS_ARETE = ["M_Body", "M_Edge"];
const CORPS_ARETE_FOND = ["M_Body", "M_Edge", "M_Fill"];
const ARETE = ["M_Edge"];
const COEUR = ["M_Core"];
const CORPS_COEUR_ARETE = ["M_Body", "M_Core", "M_Edge"];
const COEUR_ARETE = ["M_Core", "M_Edge"];

// Slots de matériau de chaque asset du highway (docs/art/notes.md §1.2) ; les assets d'avant les
// slots ont un matériau repère à leur nom, peint d'un bloc.
const SLOTS_HIGHWAY: Record<string, string[]> = {
  SM_Chevron: ARETE,
  SM_ChevronDouble: COEUR,
  SM_ChevronOutline: ARETE,
  SM_ChevronSpike: ARETE,
  SM_ChordLink: CORPS_ARETE,
  SM_Crossfader: ["M_Crossfader"],
  SM_EuphoriaGate: CORPS_ARETE,
  SM_EuphoriaGateLow: CORPS_ARETE,
  SM_EuphoriaRail: ARETE,
  SM_IconCentre: CORPS_ARETE,
  SM_IconDial: CORPS_ARETE,
  SM_IconFader: CORPS_ARETE,
  SM_IconPad: CORPS_ARETE_FOND,
  SM_NoteScratch: COEUR_ARETE,
  SM_NoteTap: CORPS_COEUR_ARETE,
  SM_NoteTapDiamond: CORPS_COEUR_ARETE,
  SM_NoteTapTall: CORPS_COEUR_ARETE,
  SM_TailJoint: ARETE,
  SM_TailStop: ARETE,
  SM_TailStraight: CORPS_ARETE_FOND,
  SM_TailZigzag: ARETE,
  SM_ZoneGate: ARETE,
  SM_ZonePlate: CORPS_ARETE_FOND,
  SM_ZoneStripe: ARETE,
};

describe("assets exportés vers public/art", () => {
  it("chaque script d'asset a son .glb, et public/art n'a que ceux-là", () => {
    const attendus = MODULES.map((m) => `art/${m.categorie}/${m.nom}.glb`).sort();
    const presents = readdirSync(join(PUBLIC, "art"), { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => relative(PUBLIC, join(f.parentPath, f.name)).split(sep).join("/"))
      .sort();
    expect(presents).toEqual(attendus);
  });

  it("le chemin d'un asset est art/<Catégorie>/<Nom>.glb sous la base de la page", () => {
    expect(cheminAsset("Highway", "SM_NoteTap")).toBe("/art/Highway/SM_NoteTap.glb");
    expect(cheminAsset("Highway", "SM_NoteTap", "/jeu/")).toBe("/jeu/art/Highway/SM_NoteTap.glb");
  });

  it.each(MODULES.filter((m) => m.categorie === "Highway"))(
    "$nom se charge avec son maillage et ses slots",
    async ({ categorie, nom }) => {
      const scene = await charger(categorie, nom);
      const objet = scene.getObjectByName(nom);
      expect(objet, nom).toBeDefined();
      expect(maillages(objet!).length).toBeGreaterThan(0);
      const slots = [...new Set(materiaux(objet!).map((m) => m.name))].sort();
      expect(slots).toEqual(SLOTS_HIGHWAY[nom]);
    },
  );

  it("aucun asset n'exporte d'UV : rien ne les lit, et le biseau les rend non reproductibles", async () => {
    for (const { categorie, nom } of MODULES) {
      for (const m of maillages(await charger(categorie, nom))) {
        expect(m.geometry.getAttribute("uv"), `${nom} / ${m.name}`).toBeUndefined();
      }
    }
  });
});

// Les cotes de la maquette « Cordes » (docs/art/notes.md, N1 à N5) : elles se lisent à plat, dans le
// repère de Three.js (l'horizon vers −Z).
describe("silhouettes des Notes", () => {
  async function boite(nom: string, slot?: string): Promise<Box3> {
    const scene = await charger("Highway", nom);
    scene.updateMatrixWorld(true);
    const boite = new Box3();
    for (const m of maillages(scene)) {
      if (!slot || (m.material as Material).name === slot) {
        boite.expandByObject(m, true);
      }
    }
    return boite;
  }

  it("le palet est large et profond, avec sa barre claire en travers, au milieu", async () => {
    const palet = (await boite("SM_NoteTap")).getSize(new Vector3());
    expect(palet.x).toBeCloseTo(0.72, 3);
    expect(palet.z).toBeCloseTo(0.56, 3);
    const barre = await boite("SM_NoteTap", "M_Core");
    expect(barre.getSize(new Vector3()).x).toBeGreaterThan(0.45);
    expect(barre.getCenter(new Vector3()).z).toBeCloseTo(0, 3);
  });

  it("le scratch : la tête claire devant, vers l'horizon, et deux chevrons derrière elle", async () => {
    const tete = await boite("SM_NoteScratch", "M_Core");
    const suite = await boite("SM_NoteScratch", "M_Edge");
    expect(tete.min.z).toBeLessThan(suite.min.z);
    expect(suite.max.z).toBeGreaterThan(tete.max.z + 0.7);
    // Son origine est sur la tête : c'est elle qui passe la ligne de frappe à l'heure.
    expect(tete.min.z).toBeLessThan(0);
    expect(tete.max.z).toBeGreaterThan(0);
  });

  it.each(["SM_NoteScratch", "SM_ChevronDouble", "SM_Chevron", "SM_ChevronSpike", "SM_ChevronOutline"])(
    "%s est couché : bien plus long que haut",
    async (nom) => {
      const { x, y, z } = (await boite(nom)).getSize(new Vector3());
      expect(y).toBeLessThan(0.1);
      expect(Math.min(x, z)).toBeGreaterThan(0.4);
    },
  );
});

describe("marqueur du Crossfader", () => {
  it("est une petite barre couchée, plus large que profonde et haute", async () => {
    const taille = new Box3().setFromObject(await charger("Highway", "SM_Crossfader"), true).getSize(new Vector3());
    expect(taille.x).toBeCloseTo(0.24, 3);
    expect(taille.y).toBeLessThan(0.08);
    expect(taille.z).toBeLessThan(0.08);
  });
});

describe("orientation dans Three.js", () => {
  // Repère connu : l'aiguille de SM_IconDial, en relief vers le joueur, pointe vers « 2 h » vue
  // par lui (IconAssetsTests dans Unity). Dans Three.js, le joueur regarde vers −Z : le relief
  // avance vers +Z, la droite est +X et le haut +Y. Un point Unity (X, Y, Z) se lit (X, Y, −Z).
  it("l'aiguille du dial avance vers le joueur (+Z) et pointe à 2 h, 60° à droite du haut", async () => {
    const scene = await charger("Highway", "SM_IconDial");
    scene.updateMatrixWorld(true);
    const aiguille: Vector3[] = [];
    for (const m of maillages(scene)) {
      const positions = m.geometry.getAttribute("position");
      for (let i = 0; i < positions.count; i++) {
        const p = new Vector3().fromBufferAttribute(positions, i).applyMatrix4(m.matrixWorld);
        if (p.z > 0.05) aiguille.push(p);
      }
    }
    expect(aiguille.length).toBeGreaterThan(0);
    const bout = aiguille.reduce((a, b) => (b.x * b.x + b.y * b.y > a.x * a.x + a.y * a.y ? b : a));
    // Le bout le plus loin est un coin de l'aiguille, large de 0,07 m : 8° près, comme dans Unity.
    // Un miroir en X donnerait −60°, un demi-tour ±120°.
    const angle = (Math.atan2(bout.x, bout.y) * 180) / Math.PI;
    expect(Math.abs(angle - 60)).toBeLessThan(8);
  });
});

describe("dépôt", () => {
  it("les .glb de public/art sont binaires et hors LFS", () => {
    const glb = "web/public/art/Highway/SM_NoteTap.glb";
    expect(existsSync(join(RACINE, glb))).toBe(true);
    const attributs = execFileSync("git", ["check-attr", "filter", "binary", "diff", "--", glb], {
      cwd: RACINE,
      encoding: "utf8",
    });
    expect(attributs).toContain(`${glb}: filter: unspecified`);
    expect(attributs).toContain(`${glb}: binary: set`);
  });
});
