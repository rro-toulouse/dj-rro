// Scène de jeu (PRD M14, ticket 3) : à chaque frame, l'état piloté (Partie simulée ou snapshot du
// moteur) passe par le retour visuel, le plan du highway et les vues. Vérifié sur le graphe de
// scène, sans rendu WebGL.

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import { Theme } from "../../src/highway/theme";
import { lireTimeline, type Timeline } from "../../src/highway/timeline";
import { PartieSimulee, type EtatScene } from "../../src/scene/pilotage";
import { ASSETS_HIGHWAY, PlanHighway } from "../../src/scene/plan-highway";
import { SceneJeu } from "../../src/scene/scene-jeu";
import { note, T, zone } from "../highway/aide";

const neon = Theme.NEON;

function asset(nom: string): Object3D {
  const g = new Group();
  g.name = nom;
  const m = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ name: "M_Edge" }));
  m.name = `${nom}_aretes`;
  g.add(m);
  return g;
}

const PIECES = ["Body", "CrossfaderSlot", "Jog", "JogMarker", "Crossfader", "Dial", "DialMarker"];
const BOUTONS = ["Button_Green", "Button_Red", "Button_Blue", "Button_Euphoria"];

function platine(): Object3D {
  const g = new Group();
  for (const nom of [...PIECES, ...BOUTONS]) {
    const m = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    m.name = nom;
    g.add(m);
  }
  return g;
}

function decor(): Object3D {
  const g = new Group();
  const m = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  m.name = "Neon_Column_L0";
  g.add(m);
  return g;
}

function scene(timeline: Timeline): SceneJeu {
  return new SceneJeu(timeline, neon, { highway: asset, platine: platine(), decor: decor() });
}

const DEMO = fileURLToPath(new URL("../../src/scene/timelines/demo.json", import.meta.url));
const demo = lireTimeline(JSON.parse(readFileSync(DEMO, "utf8")));

describe("SceneJeu", () => {
  it("rend des Notes et les compte pendant la lecture d'une Partie simulée", () => {
    const s = scene(demo);
    const partie = new PartieSimulee(demo);
    let precedent = 0;
    for (let t = 0; t < 6; t += 1 / 60) {
      s.frame(partie.etat(t), t, 1 / 60);
    }
    expect(s.notesRendues).toBeGreaterThan(precedent);
    precedent = s.notesRendues;
    for (let t = 6; t < 12; t += 1 / 60) {
      s.frame(partie.etat(t), t, 1 / 60);
    }
    expect(s.notesRendues).toBeGreaterThan(precedent);
  });

  it("masque une Note réussie, et la rend de nouveau quand la boucle recommence", () => {
    const timeline: Timeline = { notes: [note("tap", 10 * T, 10 * T)], zones: [] };
    const s = scene(timeline);
    const etat = (position: number, o: Partial<EtatScene> = {}): EtatScene => ({
      songPosition: position,
      videoOffsetUs: 0,
      crossfaderPosition: 0,
      platine: { platterSpeed: 0, buttons: 0, crossfaderPosition: 0, effectsParam: 0.5 },
      results: [],
      beats: 0,
      euphoria: false,
      rewinding: false,
      phraseRatee: false,
      recommence: false,
      ...o,
    });

    s.frame(etat(10 * T - 100), 0, 0);
    expect(s.highway.visibles("SM_NoteTap").length).toBe(1);
    s.frame(etat(10 * T, { results: [{ kind: "perfect", noteIndex: 0 }] }), 0.1, 0.1);
    // Plus de palet : seul l'éclat de la Lane Green, peint d'un bloc, reste sur SM_NoteTap.
    expect(s.highway.visibles("SM_NoteTap").length).toBe(1);
    expect(s.dernierPlan.notes).toEqual([]);
    s.frame(etat(10 * T - 100, { recommence: true }), 2, 0.1);
    expect(s.dernierPlan.notes).toEqual([0]);
  });

  it("passe à « Ratée » la phrase Euphoria que le Judge dit ratée, jusqu'à ce que la boucle recommence", () => {
    const timeline: Timeline = { notes: [], zones: [zone("euphoria", 10 * T, 11 * T, "red")] };
    const s = scene(timeline);
    const partie = new PartieSimulee(timeline);
    const ratees = () => s.dernierPlan.placements.filter((p) => p.role === "euphoria" && p.look.missed).length;

    s.frame({ ...partie.etat(0), songPosition: 10.2 * T, phraseRatee: true }, 0, 0);
    expect(ratees()).toBe(3);
    s.frame({ ...partie.etat(0), songPosition: 10.3 * T }, 0.1, 0.1);
    expect(ratees()).toBe(3);
    s.frame({ ...partie.etat(0), songPosition: 9.9 * T, recommence: true }, 0.2, 0.1);
    expect(ratees()).toBe(0);
  });

  it("teinte le décor de l'Euphoria, puis revient à l'accent", () => {
    const modele = decor();
    const s = new SceneJeu({ notes: [], zones: [] }, neon, { highway: asset, platine: platine(), decor: modele });
    const partie = new PartieSimulee({ notes: [], zones: [] });
    const colonne = (modele.getObjectByName("Neon_Column_L0") as Mesh).material as MeshStandardMaterial;

    s.frame({ ...partie.etat(0), euphoria: true }, 0, 0);
    expect(colonne.emissive.g).toBeCloseTo(neon.euphoriaColor.g, 6);
    s.frame(partie.etat(0.1), 0.1, 0.1);
    expect(colonne.emissive.g).toBeCloseTo(neon.accent.g, 6);
  });
});

describe("ASSETS_HIGHWAY", () => {
  const dossier = fileURLToPath(new URL("../../public/art/Highway", import.meta.url));

  it("liste les assets exportés vers public/art/Highway", () => {
    const fichiers = readdirSync(dossier).map((f) => f.replace(/\.glb$/, "")).sort();
    expect([...ASSETS_HIGHWAY].sort()).toEqual(fichiers);
  });

  it("couvre tout ce que le plan pose pour la Timeline de démonstration, dans les trois thèmes", () => {
    const partie = new PartieSimulee(demo);
    for (const theme of Theme.ALL) {
      const plan = new PlanHighway(demo.notes, demo.zones, theme);
      for (let f = partie.debut; f < partie.fin; f += T / 10) {
        for (const p of plan.composer(f, 0, 0, null, 0).placements) {
          expect(ASSETS_HIGHWAY).toContain(p.asset);
        }
      }
    }
  });
});
