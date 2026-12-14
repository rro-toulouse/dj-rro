// État visuel de la platine 3D (PRD M8, #188) :
// tiré du snapshot du moteur, le même quel que soit l'Input Device (clavier, platine Wii, contrôleur
// MIDI). Le jog accumule sa rotation à la Platter Speed d'une frame à l'autre.

import type { Snapshot } from "../moteur/etat";

/** Ce que la platine lit du snapshot du moteur. */
export type SnapshotPlatine = Pick<Snapshot, "platterSpeed" | "buttons" | "crossfaderPosition" | "effectsParam">;

/** Bits des boutons du snapshot (docs/web/files-moteur.md). */
export const BOUTONS = { green: 1, red: 2, blue: 4, euphoria: 8 } as const;

/** Ce que montre la platine 3D à un instant donné. */
export interface TurntableVisualState {
  /** Angle du jog, en degrés dans [0 ; 360[, + = sens horaire vu de dessus. */
  jogDegrees: number;
  green: boolean;
  red: boolean;
  blue: boolean;
  euphoria: boolean;
  /** Position effective du Crossfader, [−1 ; +1], Overrides compris. */
  crossfaderPosition: number;
  /** Angle du dial d'effets, en degrés, de −135 à +135. */
  dialDegrees: number;
}

export class TurntableVisual {
  /** Course du dial d'effets, en degrés, centrée sur 0. */
  static readonly DIAL_SWEEP_DEGREES = 270;

  private jog = 0;

  /** L'état après `deltaSeconds` (temps écoulé depuis l'appel précédent) au snapshot `snapshot`. */
  update(snapshot: SnapshotPlatine, deltaSeconds: number): TurntableVisualState {
    if (deltaSeconds > 0) {
      this.jog = (this.jog + snapshot.platterSpeed * 360 * deltaSeconds) % 360;
      if (this.jog < 0) {
        this.jog += 360;
      }
    }
    const boutons = snapshot.buttons;
    return {
      jogDegrees: this.jog,
      green: (boutons & BOUTONS.green) !== 0,
      red: (boutons & BOUTONS.red) !== 0,
      blue: (boutons & BOUTONS.blue) !== 0,
      euphoria: (boutons & BOUTONS.euphoria) !== 0,
      crossfaderPosition: snapshot.crossfaderPosition,
      dialDegrees: (snapshot.effectsParam - 0.5) * TurntableVisual.DIAL_SWEEP_DEGREES,
    };
  }
}
