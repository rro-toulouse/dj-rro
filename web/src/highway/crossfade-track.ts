// Le Crossfader attendu au fil de la Timeline (PRD M9 §2.1, #217).

import type { CrossfaderZone, Note, Zone } from "./timeline";

/** Un point du fil d'un Stem : profondeur depuis la ligne de frappe et abscisse. */
export interface WirePoint {
  z: number;
  x: number;
}

/** Morceau de la piste, valable de `start` au début du suivant. */
export interface Piece {
  start: number;
  target: CrossfaderZone;
  /** Morceau d'un spike : le fil y fait une pointe et non une marche. */
  isSpike: boolean;
}

/** Durée minimale d'un spike à l'écran : 0,1 s à 48 kHz, pour qu'un spike sans durée reste une
 * pointe visible. */
export const DEFAULT_MIN_SPIKE_FRAMES = 4_800;

/**
 * Le Crossfader attendu au fil de la Timeline, d'après les crossfades, les spikes et les Zones de
 * centre forcé du Chart. C'est ce que suivent les fils des Stems Green et Blue. Une suite de
 * morceaux contigus, chacun valable de son début au début du suivant ; le premier commence à −∞.
 */
export class CrossfadeTrack {
  private readonly _pieces: Piece[] = [];

  constructor(notes: readonly Note[], zones: readonly Zone[], minSpikeFrames = DEFAULT_MIN_SPIKE_FRAMES) {
    const crossfades: { debut: number; cible: CrossfaderZone }[] = [];
    const spikes: { debut: number; fin: number; cible: CrossfaderZone }[] = [];
    const forces: { debut: number; fin: number }[] = [];
    const bornes = new Set<number>([Number.NEGATIVE_INFINITY]);
    for (const note of notes) {
      if (note.kind === "crossfade") {
        crossfades.push({ debut: note.startFrames, cible: note.target });
        bornes.add(note.startFrames);
      } else if (note.kind === "spike") {
        const fin = Math.max(note.endFrames, note.startFrames + minSpikeFrames);
        spikes.push({ debut: note.startFrames, fin, cible: note.target });
        bornes.add(note.startFrames);
        bornes.add(fin);
      }
    }
    for (const zone of zones) {
      if (zone.kind !== "forced-centre") {
        continue;
      }
      forces.push({ debut: zone.startFrames, fin: zone.endFrames });
      bornes.add(zone.startFrames);
      bornes.add(zone.endFrames);
    }
    // Tri stable : de deux crossfades au même instant, le dernier du Chart l'emporte.
    crossfades.sort((a, b) => a.debut - b.debut);

    // Priorité : centre forcé, puis spike (le dernier du Chart), puis le dernier crossfade.
    let suivant = 0;
    let courant: CrossfaderZone = "centre";
    for (const borne of [...bornes].sort((a, b) => a - b)) {
      while (suivant < crossfades.length && crossfades[suivant].debut <= borne) {
        courant = crossfades[suivant++].cible;
      }
      let morceau: Piece = { start: borne, target: courant, isSpike: false };
      if (forces.some((f) => f.debut <= borne && borne < f.fin)) {
        morceau = { start: borne, target: "centre", isSpike: false };
      } else {
        for (let s = spikes.length - 1; s >= 0; s--) {
          if (spikes[s].debut <= borne && borne < spikes[s].fin) {
            morceau = { start: borne, target: spikes[s].cible, isSpike: true };
            break;
          }
        }
      }
      const dernier = this._pieces.at(-1);
      if (dernier !== undefined && dernier.target === morceau.target && dernier.isSpike === morceau.isSpike) {
        continue;
      }
      this._pieces.push(morceau);
    }
  }

  get pieces(): readonly Piece[] {
    return this._pieces;
  }

  /** Index du morceau qui contient `frames`. */
  indexAt(frames: number): number {
    let bas = 0;
    let haut = this._pieces.length - 1;
    while (bas < haut) {
      const milieu = (bas + haut + 1) >> 1;
      if (this._pieces[milieu].start <= frames) {
        bas = milieu;
      } else {
        haut = milieu - 1;
      }
    }
    return bas;
  }

  /** Crossfader attendu à `frames`. */
  expected(frames: number): CrossfaderZone {
    return this._pieces[this.indexAt(frames)].target;
  }

  /** `note` est un crossfade vers le centre alors que le Crossfader y est déjà attendu, comme celui du
   * début de chaque Chart généré : aucun Fil ne bouge et il n'y a pas de geste à montrer. Le Judge la
   * juge quand même. */
  sansGeste(note: Note): boolean {
    return note.kind === "crossfade" && note.target === "centre" && this.expected(note.startFrames - 1) === "centre";
  }

  /** Fin du morceau `index` : début du suivant, ou +∞ pour le dernier. */
  endOf(index: number): number {
    return index + 1 < this._pieces.length ? this._pieces[index + 1].start : Number.POSITIVE_INFINITY;
  }
}
