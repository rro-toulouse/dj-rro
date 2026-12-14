// Encodage des commandes du moteur (thread principal), au format de docs/web/files-moteur.md :
// mot 0 `kind`, mot 1 `word`, octets 8 à 15 `at` (f64), 16 à 23 `x` (f64), 24 `y` (f32), 28 `z` (f32).

import * as F from "./format";

/** État d'un Input Device, déjà normalisé (Turntable State). */
export interface EtatPlatine {
  /** Boutons appuyés, en bits logiques (Green 1, Red 2, Blue 4, Euphoria 8, + 16, − 32). */
  buttons: number;
  /** Platter Speed, en tours/s. */
  platterSpeed: number;
  /** Crossfader, [−1 ; +1]. */
  crossfader: number;
  /** Dial d'effets, [0 ; 1]. */
  effectsDial: number;
}

export type SourceOverride = typeof F.OVERRIDE_REWIND | typeof F.OVERRIDE_EUPHORIA | typeof F.OVERRIDE_CENTRE;

/** Encodeur de commandes : chaque méthode remplit le même message de 8 mots et le renvoie, prêt
 * à être écrit dans la file (`FileSab.ecrire(message, 0)`). `at` : Output Clock en frames. */
export function encodeur() {
  const octets = new ArrayBuffer(F.MOTS_COMMANDE * 4);
  const mots = new Int32Array(octets);
  const vue = new DataView(octets);

  function remplir(kind: number, at: number, word = 0, x = 0, y = 0, z = 0): Int32Array {
    vue.setUint32(0, kind, true);
    vue.setUint32(4, word, true);
    vue.setFloat64(8, at, true);
    vue.setFloat64(16, x, true);
    vue.setFloat32(24, y, true);
    vue.setFloat32(28, z, true);
    return mots;
  }

  return {
    play: (at: number) => remplir(F.CMD_PLAY, at),
    pause: (at: number) => remplir(F.CMD_PAUSE, at),
    /** Song Position visée, en frames. */
    seek: (at: number, frames: number) => remplir(F.CMD_SEEK, at, 0, frames),
    input: (at: number, e: EtatPlatine) =>
      remplir(F.CMD_INPUT, at, e.buttons, e.platterSpeed, e.crossfader, e.effectsDial),
    /** Active l'Override `source` vers `cible`, ou le libère (`null`). */
    crossfaderOverride: (at: number, source: SourceOverride, cible: number | null) =>
      remplir(F.CMD_OVERRIDE, at, source, 0, cible ?? Number.NaN),
    euphoria: (at: number, active: boolean) => remplir(F.CMD_EUPHORIA, at, active ? 1 : 0),
    rewind: (at: number) => remplir(F.CMD_REWIND, at),
    /** Offsets de calibration, en frames. */
    offsets: (at: number, audio: number, video: number) => remplir(F.CMD_OFFSETS, at, 0, audio, video),
    /** Latence de sortie du navigateur, en frames. */
    latenceSortie: (at: number, frames: number) => remplir(F.CMD_OUTPUT_LATENCY, at, 0, frames),
  };
}
