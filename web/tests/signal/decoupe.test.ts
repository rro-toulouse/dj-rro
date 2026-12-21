// La découpe d'un Stem en Opus pour l'Extrait : les pages d'en-tête, puis celles qui couvrent le
// passage voulu. La fin exacte du passage gardé est connue : c'est elle qui aligne les trois Stems.

import { describe, expect, it } from "vitest";
import { EcrivainOggOpus, FRAMES_PAR_PAQUET } from "../../src/import/ogg-opus";
import { decouperOpus, dureeOpus } from "../../src/signal/decoupe";

const PRE_SKIP = 312;

async function stem(secondes: number, octetsParPaquet = 40): Promise<Uint8Array> {
  const e = new EcrivainOggOpus(PRE_SKIP);
  const frames = secondes * 48_000;
  for (let i = 0; i < Math.ceil((frames + PRE_SKIP) / FRAMES_PAR_PAQUET); i++) {
    e.ajouter(new Uint8Array(octetsParPaquet).fill(i % 251));
  }
  return new Uint8Array(await e.finir(frames).arrayBuffer());
}

describe("decouperOpus", () => {
  it("lit la durée du Stem, sans le pre-skip", async () => {
    expect(dureeOpus(await stem(90))).toBe(90 * 48_000);
  });

  it("garde les en-têtes et les seules pages du passage, dont il donne la fin", async () => {
    const entier = await stem(90);
    const { octets, fin } = decouperOpus(entier, 30 * 48_000, 20 * 48_000)!;
    expect(new TextDecoder().decode(octets.subarray(28, 36))).toBe("OpusHead");
    // Une page dure une seconde : le passage déborde de moins de deux pages.
    expect(fin).toBeGreaterThanOrEqual(50 * 48_000);
    expect(fin).toBeLessThan(52 * 48_000);
    expect(octets.length).toBeLessThan(entier.length * 0.3);
    expect(octets.length).toBeGreaterThan(entier.length * 0.2);
  });

  it("rend tout le Stem s'il est plus court que le passage", async () => {
    const entier = await stem(4);
    const { octets, fin } = decouperOpus(entier, 0, 20 * 48_000)!;
    expect(octets.length).toBe(entier.length);
    expect(fin).toBe(4 * 48_000);
  });

  it("refuse ce qui n'est pas un Ogg Opus", () => {
    expect(decouperOpus(new Uint8Array([0x66, 0x4c, 0x61, 0x43]), 0, 1)).toBeNull();
    expect(dureeOpus(new Uint8Array(0))).toBeNull();
  });
});
