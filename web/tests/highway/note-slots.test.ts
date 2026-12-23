// Slots de matériau des assets du highway (docs/art/notes.md §1.2 et §1.5, #227), traduit de
// NoteSlotsTests : chaque maillage expose M_Body, M_Edge et M_Fill ; la scène les peint d'après le
// thème et l'état de la Note.

import { describe, expect, it } from "vitest";
import { HighwayFeedback, type NoteLook } from "../../src/highway/highway-feedback";
import * as NoteGlyph from "../../src/highway/note-glyph";
import * as NoteSlots from "../../src/highway/note-slots";
import { Theme, ThemeColor } from "../../src/highway/theme";
import * as ZonePlate from "../../src/highway/zone-plate";
import { note } from "./aide";

const NEON = Theme.NEON;
const A_VENIR: NoteLook = { visible: true, glow: 1, missed: false };

describe("NoteSlots", () => {
  it("le slot se lit dans le nom du matériau", () => {
    expect(NoteSlots.fromName("M_Body")).toBe("body");
    expect(NoteSlots.fromName("M_Edge")).toBe("edge");
    expect(NoteSlots.fromName("M_Fill")).toBe("fill");
    expect(NoteSlots.fromName("M_Core")).toBe("core");
    // Blender suffixe les doublons ; Unity ajoute « (Instance) » aux copies.
    expect(NoteSlots.fromName("M_Edge.001")).toBe("edge");
    expect(NoteSlots.fromName("M_Fill (Instance)")).toBe("fill");
    // Un asset sans slots (SM_Lane, icônes) garde le matériau néon d'un bloc.
    expect(NoteSlots.fromName("M_Lane")).toBe("none");
    expect(NoteSlots.fromName(null)).toBe("none");
    expect(NoteSlots.fromName("")).toBe("none");
  });

  it("le corps est presque noir et sans émission", () => {
    const corps = NoteSlots.paint("body", NEON.green, NEON, A_VENIR, "normal");

    expect(corps.color.r + corps.color.g + corps.color.b).toBeLessThan(0.15);
    expect(corps.emission).toBe(0);
    expect(corps.alpha).toBe(1);
  });

  it("l'arête brille au jeton fois noteGlow", () => {
    const arete = NoteSlots.paint("edge", NEON.green, NEON, A_VENIR, "normal");

    expect(arete.color.distanceTo(NEON.green)).toBeCloseTo(0, 6);
    expect(arete.emission).toBeCloseTo(NEON.noteGlow, 6);
    expect(arete.alpha).toBe(1);
    // Une Note tenue brille plus fort (HighwayFeedback.HELD_GLOW).
    const tenue = NoteSlots.paint(
      "edge",
      NEON.green,
      NEON,
      { visible: true, glow: HighwayFeedback.HELD_GLOW, missed: false },
      "normal",
    );
    expect(tenue.emission).toBeCloseTo(NEON.noteGlow * HighwayFeedback.HELD_GLOW, 6);
  });

  it("le cœur tire vers le blanc et brille plus que l'arête, sauf si la Note est ratée", () => {
    const blanc = new ThemeColor(1, 1, 1);
    const coeur = NoteSlots.paint("core", NEON.green, NEON, A_VENIR, "normal");
    const arete = NoteSlots.paint("edge", NEON.green, NEON, A_VENIR, "normal");
    expect(coeur.color.distanceTo(blanc)).toBeLessThan(NEON.green.distanceTo(blanc) / 2);
    expect(coeur.emission).toBeGreaterThan(arete.emission);
    expect(coeur.alpha).toBe(1);

    const ratee: NoteLook = { visible: true, glow: HighwayFeedback.DIM_GLOW, missed: true };
    expect(NoteSlots.paint("core", NEON.green, NEON, ratee, "normal")).toEqual(NoteSlots.paint("edge", NEON.green, NEON, ratee, "normal"));
    // Le Rewind le teinte comme l'arête.
    const rewind = NoteSlots.paint("core", NEON.green, NEON, A_VENIR, "rewind");
    expect(rewind.color.distanceTo(coeur.color)).toBeGreaterThan(0.05);
  });

  it("le remplissage est translucide à zoneGlow", () => {
    const fond = NoteSlots.paint("fill", NEON.blue, NEON, A_VENIR, "normal");

    expect(fond.color.distanceTo(NEON.blue)).toBeCloseTo(0, 6);
    expect(fond.emission).toBeCloseTo(NEON.zoneGlow, 6);
    expect(fond.alpha).toBeCloseTo(0.35, 6);
  });

  it("une Note ratée a une arête grise à 20 %", () => {
    const ratee: NoteLook = { visible: true, glow: HighwayFeedback.DIM_GLOW, missed: true };

    const arete = NoteSlots.paint("edge", NEON.red, NEON, ratee, "normal");

    expect(arete.emission).toBeCloseTo(NEON.noteGlow * 0.2, 6);
    expect(arete.color.r, "gris").toBeCloseTo(arete.color.g, 6);
    expect(arete.color.g, "gris").toBeCloseTo(arete.color.b, 6);
  });

  it("en Rewind les arêtes virent à la moitié ; en Euphoria la Note garde sa Lane", () => {
    const rewind = NoteSlots.paint("edge", NEON.green, NEON, A_VENIR, "rewind");

    expect(rewind.color.distanceTo(NEON.rewindColor)).toBeCloseTo(NEON.green.distanceTo(NEON.rewindColor) / 2, 5);
    // Le corps ne change pas.
    expect(NoteSlots.paint("body", NEON.green, NEON, A_VENIR, "rewind").emission).toBe(0);
  });

  it("l'ambiance vient du retour visuel : seul le Rewind teinte les Notes", () => {
    expect(NoteSlots.mood(false)).toBe("normal");
    expect(NoteSlots.mood(true)).toBe("rewind");
  });

  it("chaque forme a son asset", () => {
    expect(NoteGlyph.asset("puck", "bar")).toBe("SM_NoteTap");
    expect(NoteGlyph.asset("puck", "diamond")).toBe("SM_NoteTapDiamond");
    expect(NoteGlyph.asset("puck", "tall")).toBe("SM_NoteTapTall");
    // Haut et bas : le même maillage, tourné par le code (N2, N3).
    expect(NoteGlyph.asset("chevron-forward", "bar")).toBe("SM_NoteScratch");
    expect(NoteGlyph.asset("chevron-back", "diamond")).toBe("SM_NoteScratch");
    expect(NoteGlyph.asset("chevron-both", "bar")).toBe("SM_ChevronDouble");
    expect(NoteGlyph.asset("chevron-side", "bar")).toBe("SM_Chevron");
    expect(NoteGlyph.asset("link", "bar")).toBe("SM_ChordLink");
    // Les plaques de Zone, leurs barres et leurs rayures (N6, N10, #229).
    expect(NoteGlyph.asset("plate", "bar")).toBe("SM_ZonePlate");
    expect(ZonePlate.GATE_ASSET).toBe("SM_ZoneGate");
    expect(ZonePlate.STRIPE_ASSET).toBe("SM_ZoneStripe");
  });

  it("chaque traînée a ses assets", () => {
    expect(NoteGlyph.tailAssets("straight")).toEqual({ segment: "SM_TailStraight", piece: "SM_TailStop" });
    expect(NoteGlyph.tailAssets("zigzag")).toEqual({ segment: "SM_TailZigzag", piece: "SM_TailJoint" });
  });

  it("une Note manquée est marquée ratée", () => {
    const notes = [note("tap", 48_000, 48_000, { lane: "green" }), note("tap", 96_000, 96_000, { lane: "red" })];
    const retour = new HighwayFeedback(notes);
    retour.update([{ kind: "miss", noteIndex: 0 }], 0, false, false, 1);

    expect(retour.look(0).missed).toBe(true);
    expect(retour.look(1).missed).toBe(false);
  });
});
