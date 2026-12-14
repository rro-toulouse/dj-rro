// Positions du highway (PRD M7b, #154, CA-5), traduit de HighwayLayoutTests : calculées sans rendu.
// Par défaut, 2 s de Notes visibles sur 20 unités de long, Lanes espacées d'une unité, 0,25 s
// visibles après la ligne.

import { describe, expect, it } from "vitest";
import { HighwayLayout, type HighwayItem } from "../../src/highway/highway-layout";
import type { Note, Zone } from "../../src/highway/timeline";
import { note, T, zone } from "./aide";

const layout = new HighwayLayout();

function visibles(notes: Note[], zones: Zone[], affichee: number): HighwayItem[] {
  const items: HighwayItem[] = [];
  layout.visible(notes, zones, affichee, items);
  return items;
}

describe("HighwayLayout", () => {
  it("une Note est sur la ligne de frappe à son instant et au bout après l'anticipation", () => {
    expect(layout.z(10 * T, 10 * T)).toBe(0);
    expect(layout.z(12 * T, 10 * T)).toBeCloseTo(20, 5);
    expect(layout.z(10 * T + T / 2, 10 * T)).toBeCloseTo(5, 5);
    // Déjà passée : derrière la ligne.
    expect(layout.z(10 * T - T / 4, 10 * T)).toBeCloseTo(-2.5, 5);
  });

  it("la vitesse se règle par l'anticipation", () => {
    const lent = new HighwayLayout({ lookaheadSeconds: 4 });
    const court = new HighwayLayout({ length: 10 });

    expect(lent.z(12 * T, 10 * T)).toBeCloseTo(10, 5);
    // La longueur change l'échelle, pas la durée visible.
    expect(court.z(12 * T, 10 * T)).toBeCloseTo(10, 5);
  });

  it("l'offset vidéo avance la position affichée", () => {
    // 10 ms = 480 frames : un écran en retard voit les Notes plus tôt.
    expect(HighwayLayout.displayPosition(10 * T, 10_000)).toBe(10 * T + 480);
    expect(HighwayLayout.displayPosition(10 * T, -5_000)).toBe(10 * T - 240);
  });

  it("les Lanes et les cibles du Crossfader ont leur abscisse", () => {
    expect(layout.laneX("green")).toBe(-1);
    expect(layout.laneX("red")).toBe(0);
    expect(layout.laneX("blue")).toBe(1);
    // Les cibles du Crossfader sont sur les fils écartés (PRD M9 §2.1, StemWire).
    expect(layout.targetX("green")).toBeCloseTo(-1.6, 5);
    expect(layout.targetX("centre")).toBe(0);
    expect(layout.targetX("blue")).toBeCloseTo(1.6, 5);
    expect(layout.crossfaderX(0.5)).toBeCloseTo(0.8, 5);
  });

  it("seuls les éléments de la fenêtre sont visibles avec leur abscisse et leur profondeur", () => {
    const notes = [
      note("tap", 10 * T - T / 2, 10 * T - T / 2, { lane: "red" }), // trop tôt
      note("tap", 10 * T - T / 8, 10 * T - T / 8, { lane: "green" }), // juste passée
      note("scratch", 10 * T + T, 10 * T + T, { lane: "blue", direction: "down" }),
      note("crossfade", 11 * T, 11 * T, { target: "centre" }),
      note("spike", 11 * T + T / 2, 11 * T + T / 2, { target: "blue" }),
      note("tap", 13 * T, 13 * T, { lane: "red" }), // trop tard
    ];

    const items = visibles(notes, [], 10 * T);

    expect(items.map((i) => i.index)).toEqual([1, 2, 3, 4]);
    expect(items[0].kind).toBe("tap");
    expect(items[0].x).toBe(-1);
    expect(items[0].zStart).toBeCloseTo(-1.25, 5);
    expect(items[1].kind).toBe("scratch");
    expect(items[1].x).toBe(1);
    expect(items[1].direction).toBe("down");
    expect(items[1].zStart).toBeCloseTo(10, 5);
    expect(items[2].kind).toBe("crossfade");
    // L'abscisse d'un crossfade est celle de sa cible, pas d'une Lane.
    expect(items[2].x).toBe(0);
    expect(items[3].kind).toBe("spike");
    expect(items[3].x).toBeCloseTo(1.6, 5);
  });

  it("une Note tenue et une Zone sont bornées à la fenêtre", () => {
    const notes = [note("tap", 9 * T, 15 * T, { lane: "blue" })];
    const zones = [
      zone("scratch", 10 * T + T / 2, 11 * T, "green"),
      zone("effect", 20 * T, 21 * T, "all"), // trop tard
      zone("euphoria", 5 * T, 10 * T + T, "red"),
    ];

    const items = visibles(notes, zones, 10 * T);

    const tenues = items.filter((i) => i.kind === "tap");
    expect(tenues).toHaveLength(1);
    // Commencée avant la fenêtre, finie après : bornée à [−2,5 ; 20].
    expect(tenues[0].zStart).toBeCloseTo(-2.5, 5);
    expect(tenues[0].zEnd).toBeCloseTo(20, 5);
    const zonesVisibles = items.filter((i) => i.kind === "zone");
    expect(zonesVisibles.map((i) => i.index)).toEqual([0, 2]);
    expect(zonesVisibles[0].zoneKind).toBe("scratch");
    expect(zonesVisibles[0].x).toBe(-1);
    expect(zonesVisibles[0].zStart).toBeCloseTo(5, 5);
    expect(zonesVisibles[0].zEnd).toBeCloseTo(10, 5);
    // Une Zone s'arrête à la ligne de frappe : rien ne dépasse derrière.
    expect(zonesVisibles[1].zStart).toBeCloseTo(0, 5);
    expect(zonesVisibles[1].zoneKind).toBe("euphoria");
  });

  it("une Zone finie avant la ligne de frappe n'est plus visible", () => {
    // Finie 0,125 s avant : une Note y serait encore visible, pas une Zone.
    const zones = [zone("scratch", 9 * T, 10 * T - T / 8, "red")];

    expect(visibles([], zones, 10 * T)).toEqual([]);
  });
});
