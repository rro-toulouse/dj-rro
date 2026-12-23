// Pilotage de la scène (PRD M14, ticket 3) : à chaque frame, la Song Position et ce qui anime la
// scène viennent d'une Partie simulée sur la Timeline de test, ou du snapshot du moteur de M12.

import { describe, expect, it } from "vitest";
import type { Snapshot } from "../../src/moteur/etat";
import { etatDuSnapshot, PartieSimulee } from "../../src/scene/pilotage";
import type { Timeline, Zone } from "../../src/highway/timeline";
import { crossfade, freestyle, note, T, zone } from "../highway/aide";

const timeline: Timeline = {
  notes: [
    note("tap", 10 * T, 10 * T, { lane: "green" }),
    note("scratch", 11 * T, 12 * T, { lane: "red", direction: "down" }),
    crossfade(13 * T, "blue"),
  ],
  zones: [zone("effect", 14 * T, 15 * T, "all")],
  tempos: [],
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

  it("suit la ligne idéale d'une Zone de crossfade freestyle", () => {
    const zones = [zone("freestyle-crossfade", 10 * T, 13 * T, "red")];
    const partie = new PartieSimulee({ notes: [freestyle(11 * T, 12 * T, "green")], zones, tempos: [] });
    expect([2.5, 3.5, 4.5].map((s) => partie.etat(s).crossfaderPosition)).toEqual([0, -1, 0]);
  });

  it("fait les gestes des Zones : le bouton des effets tourne, un sample se rejoue, le plateau va et vient", () => {
    const zones = [zone("effect", 10 * T, 14 * T, "all"), zone("sample", 14 * T, 16 * T, "blue"), zone("scratch", 16 * T, 18 * T, "green")];
    const partie = new PartieSimulee({ notes: [], zones, tempos: [] });
    const etats = Array.from({ length: 100 }, (_, i) => partie.etat(2 + i * 0.08));
    const pendant = (z: Zone) => etats.filter((e) => e.songPosition >= z.startFrames && e.songPosition < z.endFrames);
    const effets = pendant(zones[0]).map((e) => e.effet);
    expect(Math.min(...effets)).toBeLessThan(0.1);
    expect(Math.max(...effets)).toBeGreaterThan(0.9);
    expect(new Set(pendant(zones[1]).map((e) => e.boutons))).toEqual(new Set([0, 4]));
    const deck = pendant(zones[2]).map((e) => e.positions.green - e.songPosition);
    expect(Math.min(...deck)).toBeLessThan(0);
    expect(Math.max(...deck)).toBeGreaterThan(0);
    expect(pendant(zones[2]).every((e) => e.boutons === 1 && e.positions.blue === e.songPosition)).toBe(true);
    expect(pendant(zones[0]).every((e) => e.boutons === 0 && e.positions.green === e.songPosition)).toBe(true);
  });

  it("fait suivre au Crossfader le Crossfader attendu", () => {
    const partie = new PartieSimulee(timeline);
    expect(partie.etat(4).crossfaderPosition).toBe(0);
    expect(partie.etat(5.5).crossfaderPosition).toBe(1);
  });
});

describe("etatDuSnapshot", () => {
  it("lit la Song Position, l'offset vidéo en µs et le Crossfader dans le snapshot du moteur", () => {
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
    expect(etat.rewinding).toBe(true);
    expect(etat.boutons).toBe(5);
    expect(etat.effet).toBe(0.7);
    expect(etat.results).toEqual([]);
    expect(etat.recommence).toBe(false);
  });
});

describe("Partie simulée en Euphoria", () => {
  it("la tient d'un bout à l'autre, sur demande", () => {
    const timeline = { notes: [], zones: [], tempos: [] };
    expect(new PartieSimulee(timeline).etat(1).euphoria).toBe(false);
    expect(new PartieSimulee(timeline, { euphorie: true }).etat(1).euphoria).toBe(true);
  });
});
