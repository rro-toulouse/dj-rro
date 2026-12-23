// La durée d'un Mix : celle de ses Stems, tous de même longueur. Elle se lit dans l'en-tête d'un Stem
// (FLAC), ou dans sa première et sa dernière page (Opus), sans décoder l'audio. Elle se garde en
// secondes, à la milliseconde. `tools/contenu/duree.mjs` fait le même calcul pour le manifeste.

/** La fréquence du moteur, et celle des granules d'Opus (RFC 7845). */
const FREQUENCE = 48_000;
/** Une page Ogg fait au plus 65 307 octets (RFC 3533) : la dernière tient dans cette fin de fichier. */
const FIN_OGG = 65_307;
const DEBUT = 64;

/** La durée de `frames` frames à `frequence`, en secondes, à la milliseconde. */
export function dureeDesFrames(frames: number, frequence = FREQUENCE): number {
  return Math.round((frames / frequence) * 1000) / 1000;
}

const lire = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

const estAscii = (o: Uint8Array, i: number, texte: string) => [...texte].every((c, k) => o[i + k] === c.charCodeAt(0));

/** La durée du Stem `stem` (FLAC ou Opus), en secondes, ou `null` s'il ne se lit pas. */
export async function dureeDuStem(stem: Blob): Promise<number | null> {
  const debut = await lire(stem.slice(0, DEBUT));
  if (debut.length < DEBUT) {
    return null;
  }
  const v = new DataView(debut.buffer);
  if (estAscii(debut, 0, "fLaC")) {
    // STREAMINFO (RFC 9639, §8.2) : la fréquence sur 20 bits, puis le nombre de frames sur 36.
    const frequence = v.getUint32(18) >>> 12;
    const frames = (debut[21] & 0x0f) * 2 ** 32 + v.getUint32(22);
    return frequence > 0 && frames > 0 ? dureeDesFrames(frames, frequence) : null;
  }
  if (estAscii(debut, 0, "OggS") && estAscii(debut, 28, "OpusHead")) {
    const preSkip = v.getUint16(38, true);
    const fin = await lire(stem.slice(-FIN_OGG));
    for (let i = fin.length - 14; i >= 0; i--) {
      if (estAscii(fin, i, "OggS")) {
        return dureeDesFrames(Number(new DataView(fin.buffer).getBigInt64(i + 6, true)) - preSkip);
      }
    }
  }
  return null;
}

/** Une durée en minutes et secondes : « 3:42 ». */
export function ecrireDuree(secondes: number): string {
  const s = Math.round(secondes);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
