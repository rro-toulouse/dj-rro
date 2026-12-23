// La durée d'un Mix livré, lue dans un de ses Stems : le même calcul que le jeu
// (web/src/bibliotheque/duree.ts), vérifié par web/tests/bibliotheque/duree.test.ts.

const secondes = (frames, frequence) => Math.round((frames / frequence) * 1000) / 1000;

/** La durée du Stem `octets` (Buffer, FLAC ou Opus), en secondes, à la milliseconde ; `null` s'il ne se lit pas. */
export function dureeDuStem(octets) {
  if (octets.length < 64) return null;
  if (octets.toString("latin1", 0, 4) === "fLaC") {
    const frequence = octets.readUInt32BE(18) >>> 12;
    const frames = (octets[21] & 0x0f) * 2 ** 32 + octets.readUInt32BE(22);
    return frequence > 0 && frames > 0 ? secondes(frames, frequence) : null;
  }
  if (octets.toString("latin1", 0, 4) === "OggS" && octets.toString("latin1", 28, 36) === "OpusHead") {
    const page = octets.lastIndexOf("OggS");
    return secondes(Number(octets.readBigInt64LE(page + 6)) - octets.readUInt16LE(38), 48_000);
  }
  return null;
}
