// Le pilotage de la scène par une Partie (PRD M14, ticket 4) : à chaque tick, le snapshot du moteur,
// les jugements du Judge, les temps (Beat) et l'Euphoria du Judge animent le highway.

import { describe, expect, it } from "vitest";
import type { Snapshot } from "../../src/moteur/etat";
import * as F from "../../src/moteur/format";
import * as P from "../../src/partie/format";
import type { EtatJuge, Resultat, TickPartie } from "../../src/partie/partie";
import { PiloteDePartie } from "../../src/scene/pilotage";

function snapshot(songPosition: number, s: Partial<Snapshot> = {}): Snapshot {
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
    state: F.STATE_PLAYING,
    crossfaderOverride: 0,
    crossfaderZone: 1,
    buttons: 0,
    rewinding: false,
    greenDeckMode: 0,
    blueDeckMode: 0,
    commandsPending: 0,
    ...s,
  };
}

function tick(snap: Snapshot | null, resultats: Resultat[] = [], temps = 0): TickPartie {
  return { resultats, commandes: [], snapshot: snap, nouveauxJetes: 0, vientDeFinir: false, temps };
}

const juge = (e: Partial<EtatJuge> = {}): EtatJuge => ({
  score: 0,
  streak: 0,
  multiplier: 1,
  euphoriaSegments: 0,
  euphoriaActive: false,
  rewindCharges: 0,
  replaying: false,
  resultatsJetes: 0,
  meilleurStreak: 0,
  euphoriaPhrase: 0,
  ...e,
});

const r = (kind: number, note: number): Resultat => ({ kind, note, position: 0, offset: 0 });

describe("PiloteDePartie", () => {
  it("n'anime rien sans snapshot", () => {
    expect(new PiloteDePartie().etat(tick(null), null)).toBeNull();
  });

  it("lit la Song Position, le Crossfader et la platine dans le snapshot", () => {
    const etat = new PiloteDePartie().etat(
      tick(snapshot(4_800, { crossfaderPosition: -1, buttons: 5, platterSpeed: 0.4, videoOffset: 480 })),
      juge(),
    );
    expect(etat).toMatchObject({
      songPosition: 4_800,
      crossfaderPosition: -1,
      videoOffsetUs: 10_000,
      platine: { buttons: 5, platterSpeed: 0.4, crossfaderPosition: -1 },
    });
  });

  it("passe les jugements du Judge au retour visuel, sur l'index de leur Note", () => {
    const etat = new PiloteDePartie().etat(
      tick(snapshot(0), [
        r(P.RESULT_PERFECT, 0),
        r(P.RESULT_GOOD, 1),
        r(P.RESULT_MISS, 2),
        r(P.RESULT_STRAY, -1),
        r(P.RESULT_HOLD_COMPLETE, 3),
        r(P.RESULT_HOLD_BROKEN, 4),
      ]),
      juge(),
    );
    expect(etat?.results).toEqual([
      { kind: "perfect", noteIndex: 0 },
      { kind: "good", noteIndex: 1 },
      { kind: "miss", noteIndex: 2 },
      { kind: "stray", noteIndex: -1 },
      { kind: "hold-complete", noteIndex: 3 },
      { kind: "hold-broken", noteIndex: 4 },
    ]);
  });

  it("passe les temps du tick, l'Euphoria du Judge et le Rewind du moteur", () => {
    const etat = new PiloteDePartie().etat(tick(snapshot(0, { rewinding: true }), [], 2), juge({ euphoriaActive: true }));
    expect(etat).toMatchObject({ beats: 2, euphoria: true, rewinding: true });
  });

  it("passe l'Euphoria Phrase ratée du Judge", () => {
    const pilote = new PiloteDePartie();
    expect(pilote.etat(tick(snapshot(0)), juge({ euphoriaPhrase: P.PHRASE_EN_COURS }))?.phraseRatee).toBe(false);
    expect(pilote.etat(tick(snapshot(0)), juge({ euphoriaPhrase: P.PHRASE_RATEE }))?.phraseRatee).toBe(true);
    expect(pilote.etat(tick(snapshot(0)), juge({ euphoriaPhrase: P.PHRASE_HORS }))?.phraseRatee).toBe(false);
    expect(pilote.etat(tick(snapshot(0)), null)?.phraseRatee).toBe(false);
  });

  it("remet le retour visuel à zéro quand la Song Position recule : un Rewind ou une Partie recommencée", () => {
    const pilote = new PiloteDePartie();
    expect(pilote.etat(tick(snapshot(96_000)), juge())?.recommence).toBe(false);
    expect(pilote.etat(tick(snapshot(96_000)), juge())?.recommence).toBe(false);
    expect(pilote.etat(tick(snapshot(97_000)), juge())?.recommence).toBe(false);
    expect(pilote.etat(tick(snapshot(48_000)), juge())?.recommence).toBe(true);
    expect(pilote.etat(tick(snapshot(49_000)), juge())?.recommence).toBe(false);
  });
});
