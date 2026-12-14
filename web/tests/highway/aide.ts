// Aides des tests du highway (PRD M14, ticket 1).

import type {
  CrossfaderZone,
  Lane,
  Note,
  NoteKind,
  ScratchDirection,
  Zone,
  ZoneKind,
} from "../../src/highway/timeline";

/** Une seconde à 48 kHz, en frames. */
export const T = 48_000;

/** Une Note, avec des valeurs par défaut : Lane Green, scratch vers le haut,
 * cible au centre. */
export function note(
  kind: NoteKind,
  start: number,
  end: number,
  o: { lane?: Lane; direction?: ScratchDirection; target?: CrossfaderZone } = {},
): Note {
  return {
    kind,
    startFrames: start,
    endFrames: end,
    lane: o.lane ?? "green",
    direction: o.direction ?? "up",
    target: o.target ?? "centre",
  };
}

export function zone(kind: ZoneKind, start: number, end: number, lane: Lane): Zone {
  return { kind, startFrames: start, endFrames: end, lane };
}

export const crossfade = (debut: number, cible: CrossfaderZone): Note =>
  note("crossfade", debut, debut, { target: cible });

export const spike = (debut: number, fin: number, cible: CrossfaderZone): Note =>
  note("spike", debut, fin, { target: cible });

export const freestyle = (debut: number, fin: number, cible: CrossfaderZone): Note =>
  note("freestyle", debut, fin, { target: cible });

/** `x` arrondi à `decimales` décimales, sans −0 (comme `Math.Round` des tests C#). */
export function arrondi(x: number, decimales = 3): number {
  const p = 10 ** decimales;
  return Math.round(x * p) / p + 0;
}
