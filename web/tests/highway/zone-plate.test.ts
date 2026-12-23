// Plaques de Zone (docs/art/notes.md N6, N8 à N12, #229), traduit de ZonePlateTests : chaque type
// de Zone a sa plaque, sa Lane, sa largeur, son jeton et ses barres d'entrée et de sortie ; les fils
// des Stems passent en pointillés pendant une Zone de crossfade freestyle (N9). Config par défaut :
// 2 s visibles sur 20 unités (1 s = 10 unités), Lanes à ±1, fils écartés à ±1,6.

import { describe, expect, it } from "vitest";
import { CrossfadeTrack, type WirePoint } from "../../src/highway/crossfade-track";
import {
  HighwayLayout,
  type HighwayItem,
  type WireSegment,
} from "../../src/highway/highway-layout";
import type { Lane, Zone, ZoneKind } from "../../src/highway/timeline";
import * as ZonePlate from "../../src/highway/zone-plate";
import { arrondi, crossfade, T, zone } from "./aide";

const AFFICHEE = 10 * T;
const layout = new HighwayLayout();
const config = layout.config;

const forme = (kind: ZoneKind, lane: Lane) => ZonePlate.shape(kind, lane, config);

function barres(z: Zone, affichee = AFFICHEE): number[] {
  const items: HighwayItem[] = [];
  const zones = [z];
  layout.visible([], zones, affichee, items);
  const gates: number[] = [];
  const toutes: number[] = [];
  for (const item of items) {
    layout.gates(zones[item.index], item, affichee, gates);
    toutes.push(...gates);
  }
  return toutes.map((g) => arrondi(g));
}

function segments(lane: Lane, zones: Zone[]): [number, number, number, boolean][] {
  const piste = new CrossfadeTrack([], zones);
  const trace: WirePoint[] = [];
  layout.wire(lane, piste, AFFICHEE, trace);
  const sortie: WireSegment[] = [];
  layout.wireSegments(trace, zones, AFFICHEE, sortie);
  return sortie.map((s) => [arrondi(s.a.z), arrondi(s.b.z), arrondi(s.a.x), s.dashed]);
}

describe("ZonePlate", () => {
  it("une Zone d'une Lane fait 80 cm de large au jeton de sa Lane avec ses barres", () => {
    const cas: [ZoneKind, Lane][] = [
      ["effect", "green"],
      ["effect", "red"],
      ["sample", "red"],
      ["scratch", "blue"],
    ];
    for (const [kind, lane] of cas) {
      const f = forme(kind, lane);
      expect(f.lane, kind).toBe(lane);
      expect(f.width, kind).toBeCloseTo(0.8, 5);
      expect(f.token, kind).toBe("lane");
      expect(f.gates, kind).toBe(true);
    }
  });

  it("les Zones dont le code dessine le geste n'ont pas de plaque", () => {
    expect(forme("scratch", "green").plate).toBe(false);
    expect(forme("sample", "red").plate).toBe(false);
    expect(forme("effect", "green").plate).toBe(false);
    expect(forme("effect", "all").plate).toBe(false);
    expect(forme("freestyle-crossfade", "red").plate).toBe(false);
    expect(forme("forced-centre", "red").plate).toBe(true);
  });

  it("une Zone d'effets toutes Lanes couvre les fils écartés au jeton Accent", () => {
    const f = forme("effect", "all");

    expect(f.lane).toBe("all");
    expect(f.token).toBe("accent");
    expect(f.gates).toBe(true);
    // Comme la ligne de frappe : d'un fil écarté à l'autre, plus une demi-plaque de chaque côté.
    expect(f.width).toBeCloseTo(2 * layout.outerX + 0.8, 5);
    expect(f.width / 2).toBeGreaterThan(layout.outerX + 0.3);
  });

  it("les Zones du Crossfader sont sur la Lane Red au jeton Crossfade", () => {
    for (const kind of ["freestyle-crossfade", "forced-centre"] as const) {
      for (const lane of ["all", "red"] as const) {
        const f = forme(kind, lane);
        expect(f.lane, `${kind} ${lane}`).toBe("red");
        // Le Crossfader libre va d'une butée à l'autre, avec une marge.
        expect(f.width, `${kind} ${lane}`).toBeCloseTo(kind === "forced-centre" ? 0.8 : 2 * (layout.outerX + 0.25), 5);
        expect(f.token, `${kind} ${lane}`).toBe("crossfade");
        expect(f.gates, `${kind} ${lane}`).toBe(true);
      }
    }
  });

  it("la phrase Euphoria garde sa plaque sans barres", () => {
    // Son habillage propre (N7) est un autre ticket.
    const f = forme("euphoria", "red");

    expect(f.lane).toBe("red");
    expect(f.token).toBe("lane");
    expect(f.gates).toBe(false);
  });

  it("Layout pose les Zones du Crossfader sur la Lane Red", () => {
    const zones = [
      zone("freestyle-crossfade", 10 * T + T / 2, 11 * T, "all"),
      zone("forced-centre", 11 * T, 11 * T + T / 2, "all"),
      zone("effect", 11 * T, 11 * T + T / 2, "all"),
    ];
    const items: HighwayItem[] = [];

    layout.visible([], zones, AFFICHEE, items, new CrossfadeTrack([], zones));

    expect(items).toHaveLength(3);
    expect(items[0].lane).toBe("red");
    expect(items[1].lane).toBe("red");
    expect(items[2].lane).toBe("all");
    expect(items.every((i) => i.x === 0)).toBe(true);
  });

  it("une Zone a une barre à son entrée et une à sa sortie", () => {
    // De 10,5 s à 11 s : de 5 à 10 unités.
    expect(barres(zone("effect", 10 * T + T / 2, 11 * T, "green"))).toEqual([5, 10]);
  });

  it("une barre hors de la fenêtre n'est pas posée", () => {
    // Commencée avant la ligne de frappe : pas de barre d'entrée retenue à la ligne.
    expect(barres(zone("sample", 9 * T, 10 * T + T / 2, "red"))).toEqual([5]);
    // Finie après l'horizon : pas de barre de sortie au bout.
    expect(barres(zone("sample", 11 * T + T / 2, 14 * T, "red"))).toEqual([15]);
  });

  it("une Zone coupée par une marche du fil n'a qu'une entrée et une sortie", () => {
    // Le fil Green s'écarte à 10,75 s : la Zone Green est en deux morceaux.
    const notes = [crossfade(10 * T + (3 * T) / 4, "green")];
    const zones = [zone("scratch", 10 * T + T / 2, 11 * T, "green")];
    const items: HighwayItem[] = [];
    layout.visible(notes, zones, AFFICHEE, items, new CrossfadeTrack(notes, zones));
    const morceaux = items.filter((i) => i.kind === "zone");
    expect(morceaux).toHaveLength(2);

    const gates: number[] = [];
    layout.gates(zones[0], morceaux[0], AFFICHEE, gates);
    expect(gates).toEqual([5]);
    layout.gates(zones[0], morceaux[1], AFFICHEE, gates);
    expect(gates).toEqual([10]);
  });

  it("la phrase Euphoria n'a pas de barres", () => {
    expect(barres(zone("euphoria", 10 * T + T / 2, 11 * T, "red"))).toEqual([]);
  });

  it("sans Zone freestyle le fil est plein", () => {
    const zones = [zone("effect", 10 * T + T / 2, 11 * T, "green")];

    expect(segments("green", zones)).toEqual([[0, 20, -1, false]]);
  });

  it("pendant une Zone freestyle les fils sont en pointillés", () => {
    // De 10,5 s à 11,5 s : de 5 à 15 unités, des tirets de 0,3 tous les 0,5 depuis l'entrée.
    const zones = [zone("freestyle-crossfade", 10 * T + T / 2, 11 * T + T / 2, "red")];

    for (const [lane, x] of [["green", -1], ["blue", 1]] as const) {
      const attendu: [number, number, number, boolean][] = [[0, 5, x, false]];
      for (let k = 0; k < 20; k++) {
        attendu.push([arrondi(5 + 0.5 * k), arrondi(5.3 + 0.5 * k), x, true]);
      }
      attendu.push([15, 20, x, false]);
      expect(segments(lane, zones)).toEqual(attendu);
    }
  });

  it("les pointillés défilent avec la Zone", () => {
    // Commencée 0,3 unité avant la ligne de frappe (9,97 s), finie à 2 unités (10,2 s) : les
    // tirets restent calés sur l'entrée de la Zone, le premier est coupé à la ligne.
    const zones = [zone("freestyle-crossfade", 478_560, 10 * T + T / 5, "red")];

    expect(segments("green", zones)).toEqual([
      [0.2, 0.5, -1, true],
      [0.7, 1, -1, true],
      [1.2, 1.5, -1, true],
      [1.7, 2, -1, true],
      [2, 20, -1, false],
    ]);
  });
});
