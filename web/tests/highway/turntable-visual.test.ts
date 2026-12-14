// État visuel de la platine 3D (PRD M8, #188, CA-3), traduit de TurntableVisualTests : tout vient
// du snapshot du moteur, quel que soit l'Input Device. Le jog tourne à la Platter Speed (tours par
// seconde, + = horaire).

import { describe, expect, it } from "vitest";
import { BOUTONS, TurntableVisual, type SnapshotPlatine } from "../../src/highway/turntable-visual";

function snapshot(o: Partial<SnapshotPlatine> = {}): SnapshotPlatine {
  return { platterSpeed: 0, buttons: 0, crossfaderPosition: 0, effectsParam: 0.5, ...o };
}

describe("TurntableVisual", () => {
  it("le jog tourne à la Platter Speed et s'accumule", () => {
    const platine = new TurntableVisual();

    expect(platine.update(snapshot({ platterSpeed: 1 }), 0.25).jogDegrees).toBeCloseTo(90, 3);
    expect(platine.update(snapshot({ platterSpeed: 1 }), 0.25).jogDegrees).toBeCloseTo(180, 3);
    // En arrière d'un demi-tour : retour à 0, puis −90 ramené dans [0 ; 360[.
    expect(platine.update(snapshot({ platterSpeed: -2 }), 0.25).jogDegrees).toBeCloseTo(0, 3);
    expect(platine.update(snapshot({ platterSpeed: -1 }), 0.25).jogDegrees).toBeCloseTo(270, 3);
  });

  it("un pas de temps négatif ne fait pas tourner le jog", () => {
    expect(new TurntableVisual().update(snapshot({ platterSpeed: 1 }), -0.5).jogDegrees).toBeCloseTo(0, 3);
  });

  it("les boutons appuyés s'allument", () => {
    const etat = new TurntableVisual().update(
      snapshot({ buttons: BOUTONS.green | BOUTONS.blue | BOUTONS.euphoria }),
      0,
    );

    expect(etat.green).toBe(true);
    expect(etat.red).toBe(false);
    expect(etat.blue).toBe(true);
    expect(etat.euphoria).toBe(true);
  });

  it("les bits des boutons sont ceux de docs/web/files-moteur.md", () => {
    expect(BOUTONS).toEqual({ green: 1, red: 2, blue: 4, euphoria: 8 });
  });

  it("le Crossfader est à sa position effective", () => {
    expect(new TurntableVisual().update(snapshot({ crossfaderPosition: -0.6 }), 0).crossfaderPosition).toBeCloseTo(
      -0.6,
      6,
    );
  });

  it.each([
    [0, -135],
    [0.5, 0],
    [1, 135],
  ])("le dial suit le paramètre des effets (%f)", (effets, degres) => {
    expect(new TurntableVisual().update(snapshot({ effectsParam: effets }), 0).dialDegrees).toBeCloseTo(degres, 3);
  });
});
