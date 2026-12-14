// Plan du highway pour une frame (PRD M14, ticket 3), porté de HighwayView.Render (Unity, M8 et
// M9) : chaque asset à poser, sa pose et sa peinture, calculés sans rendu. La vue (vue-highway.ts)
// ne fait que l'appliquer.

import { describe, expect, it } from "vitest";
import { HighwayFeedback } from "../../src/highway/highway-feedback";
import * as NoteSlots from "../../src/highway/note-slots";
import { Theme } from "../../src/highway/theme";
import type { Note, Zone } from "../../src/highway/timeline";
import { PlanHighway, type Placement, type Role } from "../../src/scene/plan-highway";
import { crossfade, note, T, zone } from "../highway/aide";

const neon = Theme.NEON;

function plan(notes: Note[], zones: Zone[], position: number, o: { feedback?: HighwayFeedback; t?: number } = {}) {
  return new PlanHighway(notes, zones, neon).composer(position, 0, 0, o.feedback ?? null, o.t ?? 0);
}

const parRole = (placements: readonly Placement[], role: Role) => placements.filter((p) => p.role === role);
const assets = (placements: readonly Placement[]) => placements.map((p) => p.asset);

describe("PlanHighway", () => {
  it("pose une Note visible, peinte de sa Lane, et la compte parmi les Notes rendues", () => {
    const notes = [note("tap", 11 * T, 11 * T, { lane: "blue" })];
    const p = plan(notes, [], 10 * T);

    const [palet] = parRole(p.placements, "note");
    expect(palet.asset).toBe("SM_NoteTap");
    expect(palet.index).toBe(0);
    expect(palet.pose.position).toEqual({ x: 1, y: 0.1, z: 10 });
    expect(palet.token).toBe(neon.blue);
    expect(palet.slots).toBe(true);
    expect(p.notes).toEqual([0]);
  });

  it("ne pose ni ne compte une Note hors de la fenêtre", () => {
    const p = plan([note("tap", 20 * T, 20 * T)], [], 10 * T);
    expect(parRole(p.placements, "note")).toEqual([]);
    expect(p.notes).toEqual([]);
  });

  it("pose toujours la piste Red, la ligne de frappe et le marqueur du Crossfader", () => {
    const p = new PlanHighway([], [], neon).composer(0, 0, 1, null, 0);

    const [piste] = parRole(p.placements, "piste");
    expect(piste.asset).toBe("SM_Lane");
    expect(piste.pose.position).toEqual({ x: 0, y: -0.05, z: 10 });
    expect(piste.pose.scale).toEqual({ x: 0.8, y: 0.02, z: 20 });
    expect(piste.slots).toBe(false);
    const [ligne] = parRole(p.placements, "ligne");
    expect(ligne.asset).toBe("SM_HitLine");
    // Des fils écartés l'un à l'autre plus une demi-bande : 4 unités, pour un asset de 3,2.
    expect(ligne.pose.scale.x).toBeCloseTo(1.25, 6);
    expect(ligne.legacyGlow).toBe(neon.markerGlow);
    const [crossfader] = parRole(p.placements, "crossfader");
    expect(crossfader.asset).toBe("SM_Crossfader");
    // Crossfader en butée Blue : sur le fil Blue écarté.
    expect(crossfader.pose.position.x).toBeCloseTo(1.6, 6);
  });

  it("tend les fils Green et Blue sur le highway, avec leur bande de Lane", () => {
    const p = plan([], [], 10 * T);
    const fils = parRole(p.placements, "fil");
    expect(fils.map((f) => f.asset)).toEqual(["SM_WireSegment", "SM_WireSegment"]);
    expect(fils.map((f) => f.pose.position.x)).toEqual([-1, 1]);
    // Prolongés d'une largeur de fil pour fermer les angles.
    expect(fils[0].pose.scale.z).toBeCloseTo(20.07, 6);
    const bandes = parRole(p.placements, "bande");
    expect(bandes.map((b) => b.asset)).toEqual(["SM_Lane", "SM_Lane"]);
    expect(bandes[0].pose.scale).toEqual({ x: 0.8, y: 0.02, z: 20 });
  });

  it("met un nœud au coin de chaque marche d'un fil", () => {
    // Crossfade vers Green 1 s après : le fil Green s'écarte, avec deux angles.
    const p = plan([crossfade(11 * T, "green")], [], 10 * T);
    expect(parRole(p.placements, "noeud-fil").map((n) => n.asset)).toEqual(["SM_WireJoint", "SM_WireJoint"]);
  });

  it("habille une Note tenue d'une traînée droite fermée par sa butée", () => {
    const p = plan([note("tap", 10.5 * T, 11 * T, { lane: "red" })], [], 10 * T);
    expect(assets(parRole(p.placements, "trainee"))).toEqual(["SM_TailStraight", "SM_TailStop"]);
  });

  it("habille un scratch toutes directions tenu d'un zigzag et de ses nœuds", () => {
    const p = plan([note("scratch", 10.5 * T, 11 * T, { lane: "red", direction: "any" })], [], 10 * T);
    const trainee = assets(parRole(p.placements, "trainee"));
    expect(trainee.filter((a) => a === "SM_TailZigzag").length).toBe(trainee.filter((a) => a === "SM_TailJoint").length + 1);
    expect(trainee).not.toContain("SM_TailStop");
  });

  it("habille une Zone d'effets de sa plaque, de ses barres et de son icône", () => {
    const p = plan([], [zone("effect", 10.5 * T, 11 * T, "all")], 10 * T);
    expect(assets(parRole(p.placements, "zone"))).toEqual(["SM_ZonePlate"]);
    expect(assets(parRole(p.placements, "barre"))).toEqual(["SM_ZoneGate", "SM_ZoneGate"]);
    const [icone] = parRole(p.placements, "icone");
    expect(icone.asset).toBe("SM_IconDial");
    expect(icone.token).toBe(neon.accent);
  });

  it("raye une Scratch Zone", () => {
    const p = plan([], [zone("scratch", 10.5 * T, 11 * T, "green")], 10 * T);
    expect(parRole(p.placements, "rayure").length).toBeGreaterThan(0);
  });

  it("balise une phrase Euphoria de rails et de portiques, sans plaque", () => {
    const p = plan([], [zone("euphoria", 10.5 * T, 11 * T, "red")], 10 * T);
    expect(parRole(p.placements, "zone")).toEqual([]);
    expect(assets(parRole(p.placements, "euphoria")).sort()).toEqual([
      "SM_EuphoriaGate",
      "SM_EuphoriaGateLow",
      "SM_EuphoriaRail",
      "SM_EuphoriaRail",
    ]);
    const rail = parRole(p.placements, "euphoria").find((e) => e.asset === "SM_EuphoriaRail");
    expect(rail?.token).toBe(neon.euphoriaColor);
  });

  it("masque une Note réussie et allume l'éclat de sa Lane sur la ligne de frappe", () => {
    const notes = [note("tap", 10 * T, 10 * T, { lane: "green" })];
    const feedback = new HighwayFeedback(notes);
    feedback.update([{ kind: "perfect", noteIndex: 0 }], 0, false, false, 5);

    const p = plan(notes, [], 10 * T, { feedback, t: 5 });
    expect(parRole(p.placements, "note")).toEqual([]);
    expect(p.notes).toEqual([]);
    const [eclat] = parRole(p.placements, "eclat");
    expect(eclat.asset).toBe("SM_NoteTap");
    expect(eclat.pose.position.x).toBe(-1);
    expect(eclat.legacyGlow).toBe(4);
    // Éteint une fois l'éclat fini.
    expect(parRole(plan(notes, [], 10 * T, { feedback, t: 6 }).placements, "eclat")).toEqual([]);
  });

  it("éteint une Note manquée sans la masquer", () => {
    const notes = [note("tap", 10 * T, 10 * T)];
    const feedback = new HighwayFeedback(notes);
    feedback.update([{ kind: "miss", noteIndex: 0 }], 0, false, false, 5);

    const [palet] = parRole(plan(notes, [], 10 * T, { feedback, t: 5 }).placements, "note");
    expect(palet.look.missed).toBe(true);
  });

  it("fait pulser les pistes et la ligne de frappe sur un temps", () => {
    const feedback = new HighwayFeedback([]);
    feedback.update([], 1, false, false, 5);

    const p = plan([], [], 10 * T, { feedback, t: 5 });
    expect(parRole(p.placements, "piste")[0].legacyGlow).toBeCloseTo(neon.laneGlow * 2.5, 6);
    // Les bandes des fils pulsent comme la piste Red.
    expect(parRole(p.placements, "bande")[0].legacyGlow).toBeCloseTo(neon.laneGlow * 2.5, 6);
    expect(parRole(p.placements, "ligne")[0].legacyGlow).toBeCloseTo(neon.markerGlow * 1.6, 6);
  });

  describe("Euphoria Phrase ratée (N7, #364)", () => {
    // Phrase 0 de 10,5 s à 11 s avec deux Notes, phrase 1 de 11,2 s à 11,8 s.
    const notes = [note("tap", 10.6 * T, 10.6 * T), note("tap", 10.8 * T, 10.8 * T)];
    const zones = [zone("euphoria", 10.5 * T, 11 * T, "red"), zone("euphoria", 11.2 * T, 11.8 * T, "red")];
    const euphoria = (p: { placements: readonly Placement[] }, index: number) =>
      parRole(p.placements, "euphoria").filter((e) => e.index === index);
    const ratees = (p: { placements: readonly Placement[] }) =>
      parRole(p.placements, "euphoria")
        .filter((e) => e.look.missed)
        .map((e) => `${e.index}:${e.asset}`)
        .sort();

    it("sur une Timeline scriptée, la phrase en cours passe à « Ratée » dès le premier Miss, pas les autres", () => {
      const highway = new PlanHighway(notes, zones, neon);
      const feedback = new HighwayFeedback(notes, zones);
      const frame = (position: number, ratee: boolean, o: { miss?: number; offsetUs?: number } = {}) => {
        feedback.update(o.miss === undefined ? [] : [{ kind: "miss", noteIndex: o.miss }], 0, false, false, position / T);
        feedback.phrase(ratee, position);
        return highway.composer(position, o.offsetUs ?? 0, 0, feedback, position / T);
      };

      // Phrase propre : rien de raté, ni elle ni la suivante.
      expect(ratees(frame(10.55 * T, false))).toEqual([]);
      // Premier Miss : ses rails et son portique de fin passent à « Ratée », la phrase suivante non.
      const rate = frame(10.65 * T, true, { miss: 0 });
      expect(ratees(rate)).toEqual(["0:SM_EuphoriaGateLow", "0:SM_EuphoriaRail", "0:SM_EuphoriaRail"]);
      expect(euphoria(rate, 1).length).toBeGreaterThan(0);
      // Le Judge repasse hors phrase ; l'image en retard montre encore la phrase, toujours ratée.
      expect(ratees(frame(11.05 * T, false, { offsetUs: -100_000 }))).toEqual([
        "0:SM_EuphoriaGateLow",
        "0:SM_EuphoriaRail",
        "0:SM_EuphoriaRail",
      ]);
      // La phrase suivante repart à l'état normal.
      const suivante = frame(11.3 * T, false);
      expect(euphoria(suivante, 1).length).toBeGreaterThan(0);
      expect(ratees(suivante)).toEqual([]);
    });

    it("le portique d'entrée d'une phrase ratée ne change pas", () => {
      const feedback = new HighwayFeedback(notes, zones);
      feedback.phrase(true, 10.5 * T);
      // Image en avance sur la Song Position : l'entrée est encore devant la ligne de frappe.
      const p = new PlanHighway(notes, zones, neon).composer(10.5 * T, -200_000, 0, feedback, 0);
      const entree = euphoria(p, 0).find((e) => e.asset === "SM_EuphoriaGate");
      expect(entree?.look.missed).toBe(false);
      expect(ratees(p)).toEqual(["0:SM_EuphoriaGateLow", "0:SM_EuphoriaRail", "0:SM_EuphoriaRail"]);
    });

    it.each(Theme.ALL.map((t) => [t.name, t] as const))(
      "donne aux pièces ratées l'intensité et la couleur « Ratée » du thème %s",
      (_, theme) => {
        const feedback = new HighwayFeedback(notes, zones);
        feedback.update([{ kind: "miss", noteIndex: 0 }], 0, false, false, 0);
        feedback.phrase(true, 10.65 * T);
        const p = new PlanHighway(notes, zones, theme).composer(10.65 * T, 0, 0, feedback, 0);

        const pieces = parRole(p.placements, "euphoria").filter((e) => e.look.missed);
        expect(pieces).toHaveLength(3);
        const [manquee] = parRole(p.placements, "note").filter((e) => e.index === 0);
        for (const piece of pieces) {
          // Le même aspect qu'une Note ratée, peint par les mêmes slots.
          expect(piece.look).toEqual(manquee.look);
          const arete = NoteSlots.paint("edge", piece.token, theme, piece.look, piece.mood);
          expect(arete.color).toBe(NoteSlots.MISSED_COLOR);
          expect(arete.emission).toBeCloseTo(theme.noteGlow * NoteSlots.MISSED_EDGE, 6);
          expect(piece.legacyGlow).toBeCloseTo(theme.noteGlow * HighwayFeedback.DIM_GLOW, 6);
        }
      },
    );
  });
});
