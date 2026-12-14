// La veille de la sortie son (issue #299) : quand Chrome ne reconnaît pas la sortie son, l'AudioContext
// ne tourne pas et l'Output Clock du snapshot n'avance pas. La veille le voit, contre un faux moteur
// et une horloge simulée ; une Partie qui joue ne donne rien.

import { describe, expect, it } from "vitest";
import { DELAI_SANS_SORTIE_MS, VeilleSortieSon, type MoteurVeille } from "../../src/jeu/sortie-son";
import type { Snapshot } from "../../src/moteur/etat";

/** Un faux moteur : son Output Clock et l'état de son AudioContext se règlent à la main. */
function fauxMoteur(etat: AudioContextState = "running") {
  const moteur = {
    outputClock: 0,
    sansSnapshot: false,
    contexte: { state: etat },
    snapshot: (): Snapshot | null =>
      moteur.sansSnapshot ? null : ({ outputClock: moteur.outputClock, songPosition: 0 } as Snapshot),
  };
  return moteur satisfies MoteurVeille;
}

/** Fait tourner la veille de `debut` à `fin` (ms), une frame toutes les 16 ms ; `avance` dit de
 * combien de frames l'Output Clock avance à chaque frame. Renvoie l'instant de la première alerte. */
function tourner(veille: VeilleSortieSon, moteur: ReturnType<typeof fauxMoteur>, debut: number, fin: number, avance = 768, enPause = false) {
  for (let t = debut; t <= fin; t += 16) {
    moteur.outputClock += avance;
    if (veille.frame(t, enPause)) {
      return t;
    }
  }
  return null;
}

describe("VeilleSortieSon", () => {
  it("ne dit rien d'une Partie qui joue", () => {
    const moteur = fauxMoteur();
    const veille = new VeilleSortieSon(moteur);
    expect(veille.contexteMuet()).toBe(false);
    expect(tourner(veille, moteur, 0, 10_000)).toBeNull();
  });

  it("voit l'AudioContext qui ne tourne pas après resume()", () => {
    expect(new VeilleSortieSon(fauxMoteur("suspended")).contexteMuet()).toBe(true);
    expect(new VeilleSortieSon(fauxMoteur("closed")).contexteMuet()).toBe(true);
  });

  it("voit l'Output Clock qui n'avance pas pendant le délai", () => {
    const moteur = fauxMoteur("suspended");
    const veille = new VeilleSortieSon(moteur);
    const alerte = tourner(veille, moteur, 1000, 10_000, 0);
    expect(alerte).not.toBeNull();
    expect(alerte! - 1000).toBeGreaterThanOrEqual(DELAI_SANS_SORTIE_MS);
    expect(alerte! - 1000).toBeLessThan(DELAI_SANS_SORTIE_MS + 32);
  });

  it("compte sans snapshot comme une Output Clock arrêtée", () => {
    const moteur = fauxMoteur();
    moteur.sansSnapshot = true;
    const veille = new VeilleSortieSon(moteur);
    expect(tourner(veille, moteur, 0, 5000)).not.toBeNull();
  });

  it("laisse le temps au démarrage : une Output Clock qui part tard ne donne rien", () => {
    const moteur = fauxMoteur();
    const veille = new VeilleSortieSon(moteur);
    expect(tourner(veille, moteur, 0, DELAI_SANS_SORTIE_MS - 100, 0)).toBeNull();
    expect(tourner(veille, moteur, DELAI_SANS_SORTIE_MS - 84, 10_000)).toBeNull();
  });

  it("ne compte pas le temps passé en pause", () => {
    const moteur = fauxMoteur();
    const veille = new VeilleSortieSon(moteur);
    expect(tourner(veille, moteur, 0, 1000)).toBeNull();
    expect(tourner(veille, moteur, 1016, 6000, 0, true)).toBeNull();
    // À la reprise, l'Output Clock repart : rien.
    expect(tourner(veille, moteur, 6016, 10_000)).toBeNull();
  });

  it("revoit une Output Clock qui s'arrête en cours de Partie", () => {
    const moteur = fauxMoteur();
    const veille = new VeilleSortieSon(moteur);
    expect(tourner(veille, moteur, 0, 3000)).toBeNull();
    expect(tourner(veille, moteur, 3016, 10_000, 0)).not.toBeNull();
  });
});
