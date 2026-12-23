// Au départ d'une Partie, les ondes des menus deviennent les Fils (ADR 0022) : l'avancée de
// l'alignement selon la Song Position, et les traits dessinés.

import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";
import { HighwayFraming } from "../../src/highway/highway-framing";
import { Theme } from "../../src/highway/theme";
import type { Timeline } from "../../src/highway/timeline";
import { avanceAlignement, FIN_ALIGNEMENT, PREROLL } from "../../src/scene/alignement";
import type { EtatScene } from "../../src/scene/pilotage";
import { SceneJeu, type Ouverture } from "../../src/scene/scene-jeu";
import { Enveloppe } from "../../src/signal/enveloppe";
import { hauteurDeLOnde, POINTS, type EtatOndes } from "../../src/signal/ondes";
import { note, T } from "../highway/aide";

const ondes: EtatOndes = { temps: 4, centre: 0.36, amplitude: 0.12, son: 0, points: new Float32Array(3 * POINTS) };
const ASPECT = 16 / 9;

describe("avancée de l'alignement", () => {
  const avance = (position: number, o = {}) => avanceAlignement(position, { recommence: false, calme: false, ...o });

  it("part des ondes des menus, au début du Pré-roll", () => {
    expect(avance(-PREROLL)).toBe(0);
    expect(avance((-PREROLL + FIN_ALIGNEMENT) / 2)).toBeCloseTo(0.5);
  });

  it("est finie avant que la première Note atteigne la ligne de frappe, au plus tôt à 0", () => {
    // Il reste de quoi lire une Note posée au tout début du Mix.
    expect(FIN_ALIGNEMENT).toBeLessThanOrEqual(-0.75 * T);
    expect(avance(FIN_ALIGNEMENT)).toBe(1);
    expect(avance(0)).toBe(1);
  });

  it("est sautée quand la Partie recommence, et en mouvement réduit", () => {
    expect(avance(-PREROLL, { recommence: true })).toBe(1);
    expect(avance(-PREROLL, { calme: true })).toBe(1);
  });
});

const timeline: Timeline = { notes: [note("tap", 0, 0)], zones: [], tempos: [{ startFrames: 0, beatFrames: T / 2 }] };

function scene(ouverture: Partial<Ouverture> | null, calme = false): SceneJeu {
  const asset = () => new Group().add(new Mesh(new BoxGeometry(), new MeshStandardMaterial({ name: "M_Edge" })));
  const enveloppe = () => new Enveloppe(new Float32Array(10));
  return new SceneJeu(timeline, Theme.NEON, { highway: asset }, {}, {
    enveloppes: { green: enveloppe(), blue: enveloppe(), red: enveloppe() },
    calme: () => calme,
    ouverture: ouverture && { ondes, aspect: () => ASPECT, recommence: false, ...ouverture },
  });
}

const etat = (position: number): EtatScene => ({
  songPosition: position,
  videoOffsetUs: 0,
  crossfaderPosition: 0,
  positions: { green: position, blue: position, red: position },
  boutons: 0,
  effet: 0.5,
  results: [],
  beats: 0,
  euphoria: false,
  rewinding: false,
  phraseRatee: false,
  recommence: false,
});

const roles = (s: SceneJeu) => new Set(s.dernierPlan.traits.map((t) => t.role));

describe("SceneJeu au départ d'une Partie", () => {
  it("dessine d'emblée les ondes des menus, là où ils les laissaient à l'écran", () => {
    const s = scene({});
    const pose = new HighwayFraming(s.config).for(ASPECT);
    for (const [rang, lane] of (["green", "blue", "red"] as const).entries()) {
      const fil = s.dernierPlan.traits.filter((t) => t.role === "fil" && t.lane === lane);
      expect(fil.length).toBeGreaterThan(30);
      for (const t of fil) {
        const p = HighwayFraming.project(pose, ASPECT, { x: t.a.x, y: t.y, z: t.a.z });
        expect(p.y).toBeCloseTo(hauteurDeLOnde(ondes, rang, p.x, ASPECT), 6);
      }
    }
    expect(roles(s)).toEqual(new Set(["fil"]));
    expect(s.dernierPlan.placements).toEqual([]);
  });

  it("en chemin, les ondes quittent l'écran titre sans Note ; à la fin, le highway est en place", () => {
    const s = scene({});
    s.frame(etat(-PREROLL), 0);
    const depart = s.dernierPlan.traits;
    s.frame(etat((-PREROLL + FIN_ALIGNEMENT) / 2), 0.5);
    expect(s.dernierPlan.traits).not.toEqual(depart);
    expect(s.dernierPlan.placements).toEqual([]);

    const sans = scene(null);
    s.frame(etat(FIN_ALIGNEMENT), 1);
    sans.frame(etat(FIN_ALIGNEMENT), 1);
    expect(s.dernierPlan).toEqual(sans.dernierPlan);
    expect(s.dernierPlan.notes).toEqual([0]);
  });

  it("ne se rejoue pas quand un Rewind ramène avant la fin de l'alignement", () => {
    const s = scene({});
    s.frame(etat(0), 0);
    s.frame(etat(-PREROLL), 1);
    expect(roles(s)).toContain("ligne");
    expect(s.dernierPlan.notes).toEqual([0]);
  });

  it("le highway est en place dès le départ quand la Partie recommence ou en mouvement réduit", () => {
    for (const s of [scene({ recommence: true }), scene({}, true)]) {
      s.frame(etat(-PREROLL), 0);
      expect(roles(s)).toContain("ligne");
      expect(s.dernierPlan.notes).toEqual([0]);
    }
  });
});
