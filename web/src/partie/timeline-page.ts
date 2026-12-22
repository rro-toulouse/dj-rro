// La Timeline du highway lue dans rro-page (PRD M14, ticket 4). Les Notes et les Zones de JugePage
// sont codées comme les Engine Events (docs/web/page.md) ; le highway les lit en chaînes
// (src/highway/timeline.ts). La traduction se fait ici, une fois, et garde l'ordre des Notes :
// l'index d'une Note reste celui des jugements.

import type { CrossfaderZone, Lane, Note, NoteKind, ScratchDirection, Tempo, Timeline, Zone, ZoneKind } from "../highway/timeline";
import * as P from "./format";
import type { MarkerPage, NotePage, ZonePage } from "./juge-page";

const KINDS: Record<number, NoteKind> = {
  [P.NOTE_CROSSFADE]: "crossfade",
  [P.NOTE_TAP]: "tap",
  [P.NOTE_SCRATCH]: "scratch",
  [P.NOTE_SPIKE]: "spike",
  [P.NOTE_FREESTYLE]: "freestyle",
};
const LANES: Record<number, Lane> = { [P.LANE_GREEN]: "green", [P.LANE_BLUE]: "blue", [P.LANE_RED]: "red" };
const DIRECTIONS: Record<number, ScratchDirection> = {
  [P.DIRECTION_UP]: "up",
  [P.DIRECTION_DOWN]: "down",
  [P.DIRECTION_ANY]: "any",
};
const CIBLES: Record<number, CrossfaderZone> = {
  [P.TARGET_GREEN]: "green",
  [P.TARGET_CENTRE]: "centre",
  [P.TARGET_BLUE]: "blue",
};
/** Types de Zone, dans l'ordre du codage (octet 0 de `zone`). */
const ZONES: readonly ZoneKind[] = ["scratch", "forced-centre", "euphoria", "effect", "sample", "freestyle-crossfade"];
const ZONE_EFFET = 3;
/** Bit du paramètre d'une Zone d'effets sur tout le mix. */
const EFFET_ALL = 0x80;

/** La Timeline du highway, depuis les Notes, les Zones et les Markers de tempo de JugePage. Lève une erreur qui nomme le
 * premier code inconnu. */
export function timelineDePage(
  notes: readonly NotePage[],
  zones: readonly ZonePage[],
  markers: readonly MarkerPage[],
): Timeline {
  const tempos: Tempo[] = markers
    .filter((m) => m.kind === P.MARKER_TEMPO)
    .map((m) => ({ startFrames: m.start, beatFrames: m.beatFrames }));
  return {
    notes: notes.map((n, i) => note(n, `notes[${i}]`)),
    zones: zones.map((z, i) => zone(z, `zones[${i}]`)),
    tempos,
  };
}

function note(n: NotePage, ou: string): Note {
  const kind = code(KINDS, n.kind, `${ou}.kind`);
  const geste = kind === "tap" || kind === "scratch";
  return {
    kind,
    startFrames: n.start,
    endFrames: n.end,
    lane: geste ? code(LANES, n.lane, `${ou}.lane`) : "green",
    direction: kind === "scratch" ? code(DIRECTIONS, n.direction, `${ou}.direction`) : "up",
    target: geste ? "centre" : code(CIBLES, n.target, `${ou}.target`),
  };
}

function zone(z: ZonePage, ou: string): Zone {
  const kind = code(ZONES, z.type, `${ou}.type`);
  const all = z.type === ZONE_EFFET && (z.parametre & EFFET_ALL) !== 0;
  return {
    kind,
    startFrames: z.start,
    endFrames: z.end,
    lane: all ? "all" : code(LANES, z.lane, `${ou}.lane`),
  };
}

function code<T>(table: Readonly<Record<number, T>>, valeur: number, ou: string): T {
  const t = table[valeur];
  if (t === undefined) {
    throw new Error(`rro-page Timeline: unknown ${ou}: ${valeur}`);
  }
  return t;
}
