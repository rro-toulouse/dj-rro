// La Timeline du highway lue dans rro-page (PRD M14, ticket 4) : les Notes et les Zones de JugePage,
// codées comme les Engine Events (docs/web/page.md), deviennent celles du highway, dans le même
// ordre : l'index d'une Note reste celui des jugements.

import { describe, expect, it } from "vitest";
import * as P from "../../src/partie/format";
import type { NotePage, ZonePage } from "../../src/partie/juge-page";
import { timelineDePage } from "../../src/partie/timeline-page";

const note = (n: Partial<NotePage>): NotePage => ({ kind: P.NOTE_TAP, lane: 0, direction: 0, target: 0, start: 0, end: 0, ...n });

function zone(type: number, lane: number, parametre: number, start: number, end: number): ZonePage {
  return { zone: type | (lane << 8) | (parametre << 16), type, lane, parametre, start, end };
}

describe("timelineDePage", () => {
  it("traduit les Lanes des taps et des scratchs (0 Green, 1 Blue, 2 Red)", () => {
    const t = timelineDePage(
      [
        note({ lane: P.LANE_GREEN, start: 10, end: 10 }),
        note({ lane: P.LANE_BLUE, start: 20, end: 30 }),
        note({ kind: P.NOTE_SCRATCH, lane: P.LANE_RED, direction: P.DIRECTION_DOWN, start: 40, end: 50 }),
      ],
      [],
      [],
    );
    expect(t.notes).toEqual([
      { kind: "tap", startFrames: 10, endFrames: 10, lane: "green", direction: "up", target: "centre" },
      { kind: "tap", startFrames: 20, endFrames: 30, lane: "blue", direction: "up", target: "centre" },
      { kind: "scratch", startFrames: 40, endFrames: 50, lane: "red", direction: "down", target: "centre" },
    ]);
  });

  it("traduit les directions des scratchs", () => {
    const directions = [P.DIRECTION_UP, P.DIRECTION_DOWN, P.DIRECTION_ANY].map(
      (direction) => timelineDePage([note({ kind: P.NOTE_SCRATCH, direction })], [], []).notes[0].direction,
    );
    expect(directions).toEqual(["up", "down", "any"]);
  });

  it("traduit les cibles des crossfades, des spikes et des repères freestyle", () => {
    const t = timelineDePage(
      [
        note({ kind: P.NOTE_CROSSFADE, target: P.TARGET_GREEN }),
        note({ kind: P.NOTE_SPIKE, target: P.TARGET_BLUE }),
        note({ kind: P.NOTE_FREESTYLE, target: P.TARGET_CENTRE }),
      ],
      [],
      [],
    );
    expect(t.notes.map((n) => [n.kind, n.target, n.lane, n.direction])).toEqual([
      ["crossfade", "green", "green", "up"],
      ["spike", "blue", "green", "up"],
      ["freestyle", "centre", "green", "up"],
    ]);
  });

  it("traduit les Zones, et une Zone d'effets `all` a la Lane all", () => {
    const t = timelineDePage(
      [],
      [
        zone(0, P.LANE_RED, 0, 0, 100),
        zone(1, 0, 0, 100, 200),
        zone(2, 0, 0, 200, 300),
        zone(3, P.LANE_BLUE, 2, 300, 400),
        zone(3, 0, 0x80 | 1, 400, 500),
        zone(4, P.LANE_GREEN, 7, 500, 600),
        zone(5, 0, 0, 600, 700),
      ],
      [],
    );
    expect(t.zones).toEqual([
      { kind: "scratch", startFrames: 0, endFrames: 100, lane: "red" },
      { kind: "forced-centre", startFrames: 100, endFrames: 200, lane: "green" },
      { kind: "euphoria", startFrames: 200, endFrames: 300, lane: "green" },
      { kind: "effect", startFrames: 300, endFrames: 400, lane: "blue" },
      { kind: "effect", startFrames: 400, endFrames: 500, lane: "all" },
      { kind: "sample", startFrames: 500, endFrames: 600, lane: "green" },
      { kind: "freestyle-crossfade", startFrames: 600, endFrames: 700, lane: "green" },
    ]);
  });

  it("garde les Markers de tempo, pas les Sections", () => {
    const t = timelineDePage(
      [],
      [],
      [
        { kind: P.MARKER_TEMPO, index: 0, start: 0, beatFrames: 22_500 },
        { kind: P.MARKER_SECTION, index: 0, start: 100, beatFrames: 0 },
      ],
    );
    expect(t.tempos).toEqual([{ startFrames: 0, beatFrames: 22_500 }]);
  });

  it("refuse un code inconnu en le nommant", () => {
    expect(() => timelineDePage([note({ kind: 9 })], [], [])).toThrow(/notes\[0\]\.kind.*9/);
    expect(() => timelineDePage([], [zone(6, 0, 0, 0, 1)], [])).toThrow(/zones\[0\]\.type.*6/);
  });
});
