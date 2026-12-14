// WAV des tests du navigateur, dans Node : durée d'un golden WAV, écriture d'un rendu au format du
// moteur (48 kHz, stéréo, float 32 bits), que `rro-cli golden-compare` relit.

import { writeFileSync } from "node:fs";

/** Nombre de frames d'un WAV stéréo float 32 bits : la taille de son chunk `data` / 8. */
export function framesDuWav(octets: Buffer): number {
  for (let i = 12; i + 8 <= octets.length; ) {
    const taille = octets.readUInt32LE(i + 4);
    if (octets.toString("latin1", i, i + 4) === "data") {
      return taille / 8;
    }
    i += 8 + taille + (taille % 2);
  }
  throw new Error("WAV sans chunk data");
}

/** Écrit `pcm`, du float 32 bits stéréo entrelacé en octets, dans un WAV à 48 kHz. */
export function ecrireWav(chemin: string, pcm: Buffer): void {
  const entete = Buffer.alloc(44);
  entete.write("RIFF", 0, "latin1");
  entete.writeUInt32LE(36 + pcm.length, 4);
  entete.write("WAVEfmt ", 8, "latin1");
  entete.writeUInt32LE(16, 16);
  entete.writeUInt16LE(3, 20); // WAVE_FORMAT_IEEE_FLOAT
  entete.writeUInt16LE(2, 22);
  entete.writeUInt32LE(48_000, 24);
  entete.writeUInt32LE(48_000 * 8, 28);
  entete.writeUInt16LE(8, 32);
  entete.writeUInt16LE(32, 34);
  entete.write("data", 36, "latin1");
  entete.writeUInt32LE(pcm.length, 40);
  writeFileSync(chemin, Buffer.concat([entete, pcm]));
}
