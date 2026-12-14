// Pilotage de la scène (PRD M14, ticket 3) : à chaque frame, la Song Position et ce qui anime la
// scène. Deux sources : une Partie simulée sur une Timeline de test en JSON, qui joue chaque Note
// parfaitement, et une Partie (M13) : le snapshot du moteur et les jugements du Judge de rro-page
// (ticket 4).

import { CrossfadeTrack } from "../highway/crossfade-track";
import type { JudgeResult } from "../highway/highway-feedback";
import type { Timeline } from "../highway/timeline";
import { BOUTONS, type SnapshotPlatine } from "../highway/turntable-visual";
import type { Snapshot } from "../moteur/etat";
import * as P from "../partie/format";
import type { EtatJuge, TickPartie } from "../partie/partie";

const FRAMES_PAR_SECONDE = 48_000;

/** Ce qui anime la scène à une frame. */
export interface EtatScene {
  songPosition: number;
  videoOffsetUs: number;
  /** Position effective du Crossfader, [−1 ; +1]. */
  crossfaderPosition: number;
  platine: SnapshotPlatine;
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
  return {
    songPosition: snap.songPosition,
    videoOffsetUs: Math.round((snap.videoOffset * 1_000_000) / FRAMES_PAR_SECONDE),
    crossfaderPosition: snap.crossfaderPosition,
    platine: {
      platterSpeed: snap.platterSpeed,
      buttons: snap.buttons,
      crossfaderPosition: snap.crossfaderPosition,
      effectsParam: snap.effectsParam,
    },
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
/** Temps pendant lequel un bouton reste appuyé autour d'une Note ponctuelle, en frames. */
const AVANT_APPUI = 2_400;
const APPUI_MIN = 4_800;
/** Demi-période du va-et-vient d'un scratch toutes directions, en frames. */
const VA_ET_VIENT = 6_000;

const VITESSE_SCRATCH = { up: 1, down: -1 } as const;
const CROSSFADER = { green: -1, centre: 0, blue: 1 } as const;

/**
 * Une Partie jouée parfaitement sur une Timeline de test, en boucle : chaque Note est jugée Perfect
 * quand elle passe la ligne de frappe, les boutons de la platine s'allument sur les Notes à jouer,
 * le jog tourne pendant les scratchs, le Crossfader suit le Crossfader attendu et le dial d'effets
 * va et vient dans les Zones d'effets.
 */
export class PartieSimulee {
  /** Bornes de la boucle, en frames de Song Position. */
  readonly debut: number;
  readonly fin: number;
  private readonly track: CrossfadeTrack;
  private readonly framesParTemps: number;
  private precedente = Number.NaN;

  constructor(
    private readonly timeline: Timeline,
    bpm = 120,
  ) {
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
    const crossfader = CROSSFADER[this.track.expected(position)];
    return {
      songPosition: position,
      videoOffsetUs: 0,
      crossfaderPosition: crossfader,
      platine: this.platine(position, crossfader),
      results: this.jugements(depuis, position),
      beats: Math.floor(position / this.framesParTemps) - Math.floor(depuis / this.framesParTemps),
      euphoria: false,
      rewinding: false,
      phraseRatee: false,
      recommence,
    };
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

  private platine(position: number, crossfader: number): SnapshotPlatine {
    let buttons = 0;
    let platterSpeed = 0;
    for (const n of this.timeline.notes) {
      if (n.kind !== "tap" && n.kind !== "scratch") {
        continue;
      }
      if (position < n.startFrames - AVANT_APPUI || position > Math.max(n.endFrames, n.startFrames + APPUI_MIN)) {
        continue;
      }
      buttons |= n.lane === "green" ? BOUTONS.green : n.lane === "red" ? BOUTONS.red : BOUTONS.blue;
      if (n.kind === "scratch" && position >= n.startFrames) {
        platterSpeed =
          n.direction === "any"
            ? Math.floor((position - n.startFrames) / VA_ET_VIENT) % 2 === 0
              ? 1
              : -1
            : VITESSE_SCRATCH[n.direction];
      }
    }
    let effectsParam = 0.5;
    for (const z of this.timeline.zones) {
      if (z.kind === "effect" && position >= z.startFrames && position < z.endFrames) {
        const phase = ((position - z.startFrames) % FRAMES_PAR_SECONDE) / FRAMES_PAR_SECONDE;
        effectsParam = 1 - Math.abs(2 * phase - 1);
      }
    }
    return { platterSpeed, buttons, crossfaderPosition: crossfader, effectsParam };
  }
}
