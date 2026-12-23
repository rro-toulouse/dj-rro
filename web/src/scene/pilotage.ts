// Pilotage de la scène (PRD M14, ticket 3) : à chaque frame, la Song Position et ce qui anime la
// scène. Deux sources : une Partie simulée sur une Timeline de test en JSON, qui joue chaque Note
// parfaitement, et une Partie (M13) : le snapshot du moteur et les jugements du Judge de rro-page
// (ticket 4).

import { CrossfadeTrack } from "../highway/crossfade-track";
import type { JudgeResult } from "../highway/highway-feedback";
import type { Timeline } from "../highway/timeline";
import type { Snapshot } from "../moteur/etat";
import * as P from "../partie/format";
import { crossfaderIdeal } from "./ligne-ideale";
import type { EtatJuge, TickPartie } from "../partie/partie";

const FRAMES_PAR_SECONDE = 48_000;

export type Positions = Readonly<Record<"green" | "blue" | "red", number>>;

/** Ce qui anime la scène à une frame. */
export interface EtatScene {
  songPosition: number;
  videoOffsetUs: number;
  /** Position effective du Crossfader, [−1 ; +1]. */
  crossfaderPosition: number;
  /** La position lue de chaque Stem, en frames : celle du Deck pour Green et Blue, la Song
   * Position pour Red. */
  positions: Positions;
  /** Les boutons tenus, un bit par bouton, et la valeur des effets, [0 ; 1]. */
  boutons: number;
  effet: number;
  /** Jugements et temps (Beat) depuis la frame précédente. */
  results: JudgeResult[];
  beats: number;
  euphoria: boolean;
  rewinding: boolean;
  /** Le Judge dit l'Euphoria Phrase en cours ratée (N7, #364). */
  phraseRatee: boolean;
  /** La lecture repart du début : le retour visuel est remis à zéro. */
  recommence: boolean;
}

/** L'état de la scène lu dans le snapshot du moteur, sans jugement. */
export function etatDuSnapshot(snap: Snapshot): EtatScene {
  const red = snap.songPosition;
  // Pendant un Rewind, une seule tête lit les trois Stems (docs/engine.md §4.3).
  const [green, blue] = snap.rewinding ? [red, red] : [snap.greenDeckPosition, snap.blueDeckPosition];
  return {
    positions: { green, blue, red },
    songPosition: snap.songPosition,
    videoOffsetUs: Math.round((snap.videoOffset * 1_000_000) / FRAMES_PAR_SECONDE),
    crossfaderPosition: snap.crossfaderPosition,
    boutons: snap.buttons,
    effet: snap.effectsParam,
    results: [],
    beats: 0,
    euphoria: false,
    rewinding: snap.rewinding,
    phraseRatee: false,
    recommence: false,
  };
}

const JUGEMENTS: Record<number, JudgeResult["kind"]> = {
  [P.RESULT_PERFECT]: "perfect",
  [P.RESULT_GOOD]: "good",
  [P.RESULT_MISS]: "miss",
  [P.RESULT_STRAY]: "stray",
  [P.RESULT_HOLD_COMPLETE]: "hold-complete",
  [P.RESULT_HOLD_BROKEN]: "hold-broken",
};

/**
 * La scène pilotée par une Partie : à chaque tick, le snapshot du moteur, les jugements et les temps
 * (Beat) du tick, et l'Euphoria du Judge. Quand la Song Position recule (un Rewind, ou une Partie
 * recommencée), le retour visuel repart de zéro : les Notes rejouées sont rejugées.
 */
export class PiloteDePartie {
  private precedente = Number.NEGATIVE_INFINITY;

  /** L'état de la scène au tick `tick`, avec l'état du Judge `juge` ; `null` sans snapshot. */
  etat(tick: TickPartie, juge: EtatJuge | null): EtatScene | null {
    if (!tick.snapshot) {
      return null;
    }
    const etat = etatDuSnapshot(tick.snapshot);
    etat.recommence = tick.snapshot.songPosition < this.precedente;
    this.precedente = tick.snapshot.songPosition;
    etat.results = tick.resultats.flatMap((r) => {
      const kind = JUGEMENTS[r.kind];
      return kind ? [{ kind, noteIndex: r.note }] : [];
    });
    etat.beats = tick.temps;
    etat.euphoria = juge?.euphoriaActive ?? false;
    etat.phraseRatee = juge?.euphoriaPhrase === P.PHRASE_RATEE;
    return etat;
  }
}

/** Avance avant la première Note, et marge après la fin de la Timeline, en secondes. */
const AVANCE = 2;
const MARGE = 1;
/** Course d'un scratch simulé autour de la lecture, en frames. */
const SCRATCH = 24_000;
const BITS = { green: 1, red: 2, blue: 4 } as const;
const CROSSFADER = { green: -1, centre: 0, blue: 1 } as const;

/**
 * Une Partie jouée parfaitement sur une Timeline de test, en boucle : chaque Note est jugée Perfect
 * quand elle passe la ligne de frappe, et le Crossfader suit le Crossfader attendu.
 */
export class PartieSimulee {
  /** Bornes de la boucle, en frames de Song Position. */
  readonly debut: number;
  readonly fin: number;
  private readonly track: CrossfadeTrack;
  private readonly framesParTemps: number;
  private precedente = Number.NaN;
  private readonly euphorie: boolean;

  constructor(
    private readonly timeline: Timeline,
    { bpm = 120, euphorie = false }: { bpm?: number; euphorie?: boolean } = {},
  ) {
    this.euphorie = euphorie;
    const debuts = [...timeline.notes, ...timeline.zones].map((e) => e.startFrames);
    const fins = [...timeline.notes, ...timeline.zones].map((e) => e.endFrames);
    const premier = debuts.length > 0 ? Math.min(...debuts) : 0;
    this.debut = Math.max(0, premier - AVANCE * FRAMES_PAR_SECONDE);
    this.fin = Math.max(...fins, this.debut) + MARGE * FRAMES_PAR_SECONDE;
    this.track = new CrossfadeTrack(timeline.notes, timeline.zones);
    this.framesParTemps = (FRAMES_PAR_SECONDE * 60) / bpm;
  }

  /** L'état `secondes` après le début de la lecture. */
  etat(secondes: number): EtatScene {
    const duree = this.fin - this.debut;
    const position = this.debut + (Math.round(secondes * FRAMES_PAR_SECONDE) % duree);
    const recommence = !(position >= this.precedente);
    const depuis = recommence ? position - 1 : this.precedente;
    this.precedente = position;
    const { notes, zones } = this.timeline;
    const crossfader = crossfaderIdeal(zones, notes, this.track, position) ?? CROSSFADER[this.track.expected(position)];
    return {
      songPosition: position,
      videoOffsetUs: 0,
      crossfaderPosition: crossfader,
      ...this.gestes(position),
      results: this.jugements(depuis, position),
      beats: Math.floor(position / this.framesParTemps) - Math.floor(depuis / this.framesParTemps),
      euphoria: this.euphorie,
      rewinding: false,
      phraseRatee: false,
      recommence,
    };
  }

  /** Les gestes des Zones en cours : le bouton des effets va d'une butée à l'autre en 4 s, celui d'une
   * Zone de sample est frappé à chaque temps, et le plateau d'une Scratch Zone, bouton tenu, fait un
   * aller-retour par temps. */
  private gestes(position: number): Pick<EtatScene, "boutons" | "effet" | "positions"> {
    const positions = { green: position, blue: position, red: position };
    const temps = position / this.framesParTemps;
    let boutons = 0;
    for (const { kind, lane, startFrames, endFrames } of this.timeline.zones) {
      if (position < startFrames || position >= endFrames || lane === "all") {
        continue;
      }
      if (kind === "scratch") {
        boutons |= BITS[lane];
        positions[lane] += Math.sin(temps * 2 * Math.PI) * SCRATCH;
      } else if (kind === "sample" && temps % 1 < 0.4) {
        boutons |= BITS[lane];
      }
    }
    return { boutons, effet: 0.5 + 0.5 * Math.sin((position / FRAMES_PAR_SECONDE) * (Math.PI / 2)), positions };
  }

  /** Perfect sur chaque Note commencée dans ]depuis ; jusqua], Hold Complete sur chaque Note tenue
   * finie dans l'intervalle. */
  private jugements(depuis: number, jusqua: number): JudgeResult[] {
    const results: JudgeResult[] = [];
    const dedans = (f: number) => f > depuis && f <= jusqua;
    this.timeline.notes.forEach((n, i) => {
      if (dedans(n.startFrames)) {
        results.push({ kind: "perfect", noteIndex: i });
      }
      if (n.endFrames > n.startFrames && dedans(n.endFrames)) {
        results.push({ kind: "hold-complete", noteIndex: i });
      }
    });
    return results;
  }

}
