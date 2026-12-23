// Timeline minimale du highway (PRD M14, ticket 1) : les Notes et les Zones d'un Chart chargé,
// positionnées en frames de Song Position à 48 kHz. Le ticket 4 la remplira depuis la Timeline
// exposée par rro-page (PRD M13) ; d'ici là, elle se lit depuis une Timeline de test en JSON.
//
// Les valeurs sont des chaînes, et non les entiers de l'API C ou de rro-core : leurs numérotations
// diffèrent (CrossfaderZone, par exemple), la traduction se fera une fois, à la lecture.

/** Lane d'une Note ou d'une Zone. `all` : une Zone d'effets sur tout le mix. */
export type Lane = "green" | "red" | "blue" | "all";

export type NoteKind = "tap" | "scratch" | "crossfade" | "spike" | "freestyle";

/** Direction attendue d'un scratch. */
export type ScratchDirection = "up" | "down" | "any";

/** Zone du Crossfader : cible d'un crossfade, d'un spike ou d'un repère freestyle. */
export type CrossfaderZone = "green" | "centre" | "blue";

export type ZoneKind = "scratch" | "forced-centre" | "euphoria" | "effect" | "sample" | "freestyle-crossfade";

/** Note du Chart. `lane` et `direction` valent pour un tap ou un scratch, `target` pour un
 * crossfade, un spike ou un repère freestyle ; les autres gardent leur valeur par défaut. */
export interface Note {
  kind: NoteKind;
  startFrames: number;
  endFrames: number;
  lane: Lane;
  direction: ScratchDirection;
  target: CrossfaderZone;
}

export interface Zone {
  kind: ZoneKind;
  startFrames: number;
  endFrames: number;
  lane: Lane;
}

/** Un Marker de tempo : à partir de `startFrames`, un temps tous les `beatFrames` (fractionnaire),
 * jusqu'au suivant. */
export interface Tempo {
  startFrames: number;
  beatFrames: number;
}

/** Notes et Zones, dans l'ordre du Chart : l'index d'une Note est celui que donne le Judge. */
export interface Timeline {
  notes: Note[];
  zones: Zone[];
  /** Les Markers de tempo, triés ; la grille des lignes de temps. */
  tempos: Tempo[];
}

/** Une Note tenue finit après son début. */
export const isHeld = (note: Note): boolean => note.endFrames > note.startFrames;

/** Une Note jouée sur une Lane : un tap ou un scratch. Les autres sont des gestes du Crossfader, dont
 * la `lane` n'est qu'une valeur par défaut. */
export const surUneLane = (note: Note): boolean => note.kind === "tap" || note.kind === "scratch";

const NOTE_KINDS: readonly NoteKind[] = ["tap", "scratch", "crossfade", "spike", "freestyle"];
const ZONE_KINDS: readonly ZoneKind[] = [
  "scratch",
  "forced-centre",
  "euphoria",
  "effect",
  "sample",
  "freestyle-crossfade",
];
const LANES_DE_NOTE: readonly Lane[] = ["green", "red", "blue"];
const LANES: readonly Lane[] = ["green", "red", "blue", "all"];
const DIRECTIONS: readonly ScratchDirection[] = ["up", "down", "any"];
const CIBLES: readonly CrossfaderZone[] = ["green", "centre", "blue"];

/**
 * Lit une Timeline de test en JSON :
 * `{ "notes": [{ "kind", "start", "end"?, "lane"?, "direction"?, "target"? }], "zones": [{ "kind",
 * "start", "end", "lane" }], "tempos"?: [{ "start", "beat" }] }`, positions en frames à 48 kHz. Une Note sans `end` est ponctuelle.
 * Un tap ou un scratch a une `lane`, un scratch une `direction`, un crossfade, un spike ou un repère
 * freestyle une `target`. Lève une erreur qui nomme le premier champ fautif.
 */
export function lireTimeline(json: unknown): Timeline {
  const racine = objet(json, "la Timeline");
  return {
    notes: tableau(racine.notes, "notes").map((n, i) => lireNote(n, `notes[${i}]`)),
    zones: tableau(racine.zones, "zones").map((z, i) => lireZone(z, `zones[${i}]`)),
    tempos: racine.tempos === undefined ? [] : tableau(racine.tempos, "tempos").map((t, i) => lireTempo(t, `tempos[${i}]`)),
  };
}

function lireNote(json: unknown, ou: string): Note {
  const n = objet(json, ou);
  const kind = parmi(n.kind, NOTE_KINDS, `${ou}.kind`);
  const startFrames = position(n.start, `${ou}.start`);
  const endFrames = n.end === undefined ? startFrames : fin(n.end, startFrames, `${ou}.end`);
  const geste = kind === "tap" || kind === "scratch";
  return {
    kind,
    startFrames,
    endFrames,
    lane: geste ? parmi(n.lane, LANES_DE_NOTE, `${ou}.lane`) : "green",
    direction: kind === "scratch" ? parmi(n.direction, DIRECTIONS, `${ou}.direction`) : "up",
    target: geste ? "centre" : parmi(n.target, CIBLES, `${ou}.target`),
  };
}

function lireZone(json: unknown, ou: string): Zone {
  const z = objet(json, ou);
  const kind = parmi(z.kind, ZONE_KINDS, `${ou}.kind`);
  const startFrames = position(z.start, `${ou}.start`);
  return {
    kind,
    startFrames,
    endFrames: fin(z.end, startFrames, `${ou}.end`),
    lane: parmi(z.lane, LANES, `${ou}.lane`),
  };
}

function lireTempo(json: unknown, ou: string): Tempo {
  const t = objet(json, ou);
  if (typeof t.beat !== "number" || !(t.beat > 0)) {
    throw new Error(`Timeline: ${ou}.beat must be a positive number of frames`);
  }
  return { startFrames: position(t.start, `${ou}.start`), beatFrames: t.beat };
}

function objet(json: unknown, ou: string): Record<string, unknown> {
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    throw new Error(`Timeline: ${ou} must be an object`);
  }
  return json as Record<string, unknown>;
}

function tableau(json: unknown, ou: string): unknown[] {
  if (!Array.isArray(json)) {
    throw new Error(`Timeline: ${ou} must be an array`);
  }
  return json;
}

function position(json: unknown, ou: string): number {
  if (typeof json !== "number" || !Number.isSafeInteger(json)) {
    throw new Error(`Timeline: ${ou} must be a whole number of frames`);
  }
  return json;
}

function fin(json: unknown, debut: number, ou: string): number {
  const valeur = position(json, ou);
  if (valeur < debut) {
    throw new Error(`Timeline: ${ou} is before the start`);
  }
  return valeur;
}

function parmi<T extends string>(json: unknown, valeurs: readonly T[], ou: string): T {
  if (!valeurs.includes(json as T)) {
    throw new Error(`Timeline: ${ou} must be one of ${valeurs.join(", ")}`);
  }
  return json as T;
}
