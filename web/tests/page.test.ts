// Seam : les fonctions pures de la page (PRD M12, ticket 4) : latence de sortie envoyée à la façade,
// et chemins des fichiers choisis par <input webkitdirectory>.

import { describe, expect, it } from "vitest";
import { latenceEnFrames } from "../src/moteur/moteur-web";
import { cheminDansLeMix } from "../src/page/dossier";

describe("latenceEnFrames", () => {
  it("convertit baseLatency + outputLatency en frames de l'AudioContext", () => {
    expect(latenceEnFrames({ baseLatency: 0.005, outputLatency: 0.02, sampleRate: 48_000 })).toBe(1_200);
  });

  it("vaut 0 pour un OfflineAudioContext, qui n'a pas de latence de sortie", () => {
    expect(latenceEnFrames({ sampleRate: 48_000 })).toBe(0);
  });

  it("arrondit à la frame la plus proche", () => {
    expect(latenceEnFrames({ baseLatency: 0.00266, outputLatency: 0, sampleRate: 48_000 })).toBe(128);
  });
});

describe("cheminDansLeMix", () => {
  it("retire le dossier choisi du chemin donné par webkitdirectory", () => {
    expect(cheminDansLeMix("MonMix/green.flac")).toBe("green.flac");
    expect(cheminDansLeMix("MonMix/samples/01.wav")).toBe("samples/01.wav");
  });
});
