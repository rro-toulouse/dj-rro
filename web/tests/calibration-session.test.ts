// Seam : CalibrationSession, le déroulé de l'écran de calibration (PRD M14, ticket 5) : étape
// audio, puis vidéo, puis terminé.

import { describe, expect, it } from "vitest";
import { CalibrationSession } from "../src/calibration/session";

function taper(session: CalibrationSession, ecart: number, n = 8): void {
  for (let i = 0; i < n; i++) {
    session.ajouterTemps(1 + i * 0.5);
    session.ajouterTap(1 + i * 0.5 + ecart);
  }
}

describe("CalibrationSession", () => {
  it("mesure l'audio, puis la vidéo", () => {
    const session = new CalibrationSession({ audioUs: 1, videoUs: 2 });
    expect(session.etape).toBe("audio");
    expect(session.resultat).toEqual({ audioUs: 1, videoUs: 2 });

    taper(session, 0.03);
    expect(session.valider()).toBe(true);
    expect(session.etape).toBe("video");
    // L'étape vidéo repart sans taps.
    expect(session.nombreTaps).toBe(0);
    expect(session.nombreTemps).toBe(0);

    taper(session, -0.012);
    expect(session.valider()).toBe(true);
    expect(session.etape).toBe("fini");
    expect(session.resultat).toEqual({ audioUs: 30_000, videoUs: -12_000 });
  });

  it("une mesure impossible laisse l'étape et ses taps", () => {
    const session = new CalibrationSession({ audioUs: 5, videoUs: 6 });
    taper(session, 0.01, 2);
    expect(session.valider()).toBe(false);
    expect(session.etape).toBe("audio");
    expect(session.nombreTaps).toBe(2);
    expect(session.resultat).toEqual({ audioUs: 5, videoUs: 6 });
  });

  it("recommencer vide l'étape en cours", () => {
    const session = new CalibrationSession({ audioUs: 0, videoUs: 0 });
    taper(session, 0.01, 3);
    session.recommencer();
    expect(session.nombreTaps).toBe(0);
    expect(session.nombreTemps).toBe(0);
    expect(session.etape).toBe("audio");
  });

  it("après la fin, les taps sont ignorés", () => {
    const session = new CalibrationSession({ audioUs: 0, videoUs: 0 });
    taper(session, 0.01);
    session.valider();
    taper(session, 0.02);
    session.valider();
    session.ajouterTap(3);
    session.ajouterTemps(3);
    expect(session.nombreTaps).toBe(0);
    expect(session.nombreTemps).toBe(0);
    expect(session.valider()).toBe(false);
    expect(session.resultat).toEqual({ audioUs: 10_000, videoUs: 20_000 });
  });

  it("le résultat rendu est une copie", () => {
    const session = new CalibrationSession({ audioUs: 1, videoUs: 2 });
    session.resultat.audioUs = 99;
    expect(session.resultat).toEqual({ audioUs: 1, videoUs: 2 });
  });
});
