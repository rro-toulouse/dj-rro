// Pilotage de la scène (PRD M14, ticket 3) : à chaque frame, la Song Position et ce qui anime la
// scène viennent d'une Partie simulée sur la Timeline de test, ou du snapshot du moteur de M12.

import { describe, expect, it } from "vitest";
import type { Snapshot } from "../../src/moteur/etat";
import { etatDuSnapshot, PartieSimulee } from "../../src/scene/pilotage";
import type { Timeline } from "../../src/highway/timeline";
import { crossfade, note, T, zone } from "../highway/aide";

const timeline: Timeline = {
  notes: [
    note("tap", 10 * T, 10 * T, { lane: "green" }),
    note("scratch", 11 * T, 12 * T, { lane: "red", direction: "down" }),
    crossfade(13 * T, "blue"),
  ],
  zones: [zone("effect", 14 * T, 15 * T, "all")],
};

describe("PartieSimulee", () => {
  it("commence 2 s avant la première Note et boucle 1 s après la fin de la Timeline", () => {
    const partie = new PartieSimulee(timeline);
    expect(partie.debut).toBe(8 * T);
    expect(partie.fin).toBe(16 * T);
    expect(partie.etat(0).songPosition).toBe(8 * T);
    expect(partie.etat(1.5).songPosition).toBe(9.5 * T);
    // 8 s de boucle : à 9 s, on est 1 s après le début.
    expect(partie.etat(9).songPosition).toBe(9 * T);
  });

  it("juge Perfect chaque Note quand elle passe la ligne de frappe, et finit les Notes tenues", () => {
    const partie = new PartieSimulee(timeline);
    expect(partie.etat(0).results).toEqual([]);
    expect(partie.etat(2).results).toEqual([{ kind: "perfect", noteIndex: 0 }]);
    expect(partie.etat(2.5).results).toEqual([]);
    expect(partie.etat(3.5).results).toEqual([{ kind: "perfect", noteIndex: 1 }]);
    expect(partie.etat(4.5).results).toEqual([{ kind: "hold-complete", noteIndex: 1 }]);
  });

  it("dit quand la boucle recommence, pour remettre le retour visuel à zéro", () => {
    const partie = new PartieSimulee(timeline);
    expect(partie.etat(0).recommence).toBe(true);
    expect(partie.etat(7).recommence).toBe(false);
    expect(partie.etat(8.5).recommence).toBe(true);
  });

  it("compte les temps à 120 BPM", () => {
    const partie = new PartieSimulee(timeline);
    partie.etat(0);
    expect(partie.etat(0.25).beats).toBe(0);
    expect(partie.etat(1.25).beats).toBe(2);
  });

  it("anime la platine : boutons des Notes à jouer, scratch, Crossfader attendu et dial d'effets", () => {
    const partie = new PartieSimulee(timeline);
    expect(partie.etat(2).platine.buttons).toBe(1);
    expect(partie.etat(2.5).platine.buttons).toBe(0);
    const scratch = partie.etat(3.5).platine;
    expect(scratch.buttons).toBe(2);
    expect(scratch.platterSpeed).toBe(-1);
    expect(partie.etat(2.5).platine.platterSpeed).toBe(0);
    expect(partie.etat(4).crossfaderPosition).toBe(0);
    expect(partie.etat(5.5).crossfaderPosition).toBe(1);
    expect(partie.etat(5.5).platine.effectsParam).toBe(0.5);
    // Dans une Zone d'effets, le dial va et vient en 1 s : aux trois huitièmes, aux trois quarts.
    expect(partie.etat(6.375).platine.effectsParam).toBeCloseTo(0.75, 6);
  });
});

describe("etatDuSnapshot", () => {
  it("lit la Song Position, l'offset vidéo en µs et la platine dans le snapshot du moteur", () => {
    const snap = {
      songPosition: 12 * T,
      videoOffset: 480,
      crossfaderPosition: -0.5,
      platterSpeed: 0.3,
      buttons: 5,
      effectsParam: 0.7,
      rewinding: true,
    } as Snapshot;

    const etat = etatDuSnapshot(snap);
    expect(etat.songPosition).toBe(12 * T);
    expect(etat.videoOffsetUs).toBe(10_000);
    expect(etat.crossfaderPosition).toBe(-0.5);
    expect(etat.platine).toEqual({ platterSpeed: 0.3, buttons: 5, crossfaderPosition: -0.5, effectsParam: 0.7 });
    expect(etat.rewinding).toBe(true);
    expect(etat.results).toEqual([]);
    expect(etat.recommence).toBe(false);
  });
});
