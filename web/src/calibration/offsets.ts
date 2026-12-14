// Offsets de calibration (engine.md §2, PRD M14 ticket 5) : en µs, et en frames
// dans la commande SetOffsets (docs/web/files-moteur.md, kind 8).
//
// Ils sont gardés dans les réglages du joueur (PRD M16, ticket 4 : src/reglages/reglages.ts), lus
// par la page de calibration et par celle du jeu.

import { encodeur } from "../moteur/commandes";

/** Fréquence du moteur, en frames par seconde (`SAMPLE_RATE` de rro-core). */
const FREQUENCE = 48_000;

/** Offsets audio et vidéo, en µs. Positif : le joueur perçoit le temps en retard. */
export interface OffsetsUs {
  audioUs: number;
  videoUs: number;
}

export const OFFSETS_NULS: Readonly<OffsetsUs> = Object.freeze({ audioUs: 0, videoUs: 0 });

/** µs → frames à 48 kHz, à la frame la plus proche (demi : loin de zéro), comme `frames_from_us`
 * de rro-core. */
export function framesDepuisUs(us: number): number {
  const milliemes = (us * FREQUENCE) / 1_000;
  return Math.trunc((milliemes + Math.sign(milliemes) * 500) / 1_000) || 0;
}

/** Écrit la commande SetOffsets, au prochain bloc, dans la file des commandes ; `false` si elle
 * est pleine. */
export function envoyerOffsets(
  file: { ecrire(source: Int32Array, debut: number): boolean },
  offsets: OffsetsUs,
): boolean {
  const message = encodeur().offsets(0, framesDepuisUs(offsets.audioUs), framesDepuisUs(offsets.videoUs));
  return file.ecrire(message, 0);
}

/** Les offsets gardés, relus : nuls si la valeur est illisible. */
export function offsetsLus(brut: unknown): OffsetsUs {
  if (typeof brut === "object" && brut !== null && "audioUs" in brut && "videoUs" in brut) {
    const { audioUs, videoUs } = brut;
    if (Number.isSafeInteger(audioUs) && Number.isSafeInteger(videoUs)) {
      return { audioUs: audioUs as number, videoUs: videoUs as number };
    }
  }
  return { ...OFFSETS_NULS };
}
