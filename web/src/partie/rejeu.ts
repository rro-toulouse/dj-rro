// Le rejeu du Judge sur les ticks d'un Enregistrement (PRD M16, ticket 3). Il n'existe que pour les
// tests (CA-5) : aucun outil de relecture.
//
// Le moteur, rejoué hors ligne avec les commandes de l'Enregistrement, a rendu le flot de ses Engine
// Events. La Partie est rejouée tick par tick contre un moteur qui lui rend, à chaque tick, autant
// d'Engine Events que la Partie d'origine en avait lu et la même Song Position. Ses commandes
// (Euphoria, Rewind) ne vont nulle part : celles qu'elle avait envoyées sont dans le journal.

import type { Snapshot } from "../moteur/etat";
import * as F from "../moteur/format";
import type { DonneesEnregistrement } from "./enregistrement";
import { type EtatJuge, type Juge, type MoteurDePartie, Partie } from "./partie";

/** Un onglet qui reste au premier plan. */
const VISIBLE = { hidden: false, addEventListener: () => {}, removeEventListener: () => {} };

/** Le moteur vu par la Partie rejouée. Un tick lit d'abord les Engine Events, puis le snapshot. */
class MoteurRejoue implements MoteurDePartie {
  private tick = 0;
  private lus = 0;

  constructor(
    private readonly e: DonneesEnregistrement,
    private readonly flot: Int32Array,
    private readonly disponibles: number,
  ) {}

  viderEvenements(dest: Int32Array, max: number): number {
    const n = this.e.evenements[this.tick];
    if (n > max || this.lus + n > this.disponibles) {
      throw new Error(
        `tick ${this.tick + 1}: ${n} Engine Events to read, ${this.disponibles - this.lus} rendered by the engine`,
      );
    }
    dest.set(this.flot.subarray(this.lus * F.MOTS_EVENT, (this.lus + n) * F.MOTS_EVENT));
    this.lus += n;
    return n;
  }

  snapshot(): Snapshot | null {
    const position = this.e.positions[this.tick];
    const dernier = this.tick === this.e.positions.length - 1;
    this.tick++;
    // Avant le premier snapshot lisible, la Partie passe la plus petite Song Position.
    return position === Number.MIN_SAFE_INTEGER ? null : snapshot(position, dernier ? F.STATE_ENDED : F.STATE_PLAYING);
  }

  evenementsPerdus(): number {
    return 0;
  }

  viderJournal(): number {
    return 0;
  }

  journalPerdus(): number {
    return 0;
  }

  play(): void {}
  pause(): void {}
  euphoria(): void {}
  rewind(): void {}
}

function snapshot(songPosition: number, state: number): Snapshot {
  return {
    songPosition,
    outputClock: 0,
    crossfaderPosition: 0,
    platterSpeed: 0,
    effectsParam: 0,
    audioOffset: 0,
    videoOffset: 0,
    greenDeckPosition: 0,
    greenDeckRate: 0,
    blueDeckPosition: 0,
    blueDeckRate: 0,
    eventsDropped: 0,
    commandsRejected: 0,
    outputLatency: 0,
    state,
    crossfaderOverride: 0,
    crossfaderZone: 1,
    buttons: 0,
    rewinding: false,
    greenDeckMode: 0,
    blueDeckMode: 0,
    commandsPending: 0,
  };
}

/**
 * Rejoue `juge` sur les ticks de l'Enregistrement `e`, avec les `n` premiers Engine Events de
 * `flot` (4 mots chacun), rendus par le moteur rejoué. Renvoie l'état du Judge au dernier tick.
 */
export function rejouerJuge(e: DonneesEnregistrement, flot: Int32Array, n: number, juge: Juge): EtatJuge | null {
  const partie = new Partie(new MoteurRejoue(e, flot, n), juge, { document: VISIBLE });
  try {
    for (let i = 0; i < e.positions.length; i++) {
      partie.tick();
    }
    return partie.etat;
  } finally {
    partie.detruire();
  }
}
