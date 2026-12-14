// Seam : les offsets de calibration côté page (PRD M14, ticket 5) : conversion des µs en frames,
// commande SetOffsets écrite dans la file des commandes, et relecture des offsets gardés dans les
// réglages (PRD M16, ticket 4 : ils ont quitté `sessionStorage`).

import { describe, expect, it } from "vitest";
import { envoyerOffsets, framesDepuisUs, offsetsLus } from "../src/calibration/offsets";
import * as F from "../src/moteur/format";
import { FileSab } from "../src/temps-reel/file";

/** Relit une commande de la file : `kind`, `at`, `x` et `y`. */
function lireCommande(mots: Int32Array) {
  const vue = new DataView(mots.buffer, mots.byteOffset, F.MOTS_COMMANDE * 4);
  return {
    kind: vue.getUint32(0, true),
    at: vue.getFloat64(8, true),
    x: vue.getFloat64(16, true),
    y: vue.getFloat32(24, true),
  };
}

describe("framesDepuisUs", () => {
  // Les valeurs de frames_from_us (rro-core) : 1 frame = 125/6 µs, demi loin de zéro.
  it.each([
    [0, 0],
    [30_000, 1_440],
    [-12_000, -576],
    [10, 0],
    [11, 1],
    [-11, -1],
    [-10, 0],
    [7_800, 374],
    [-79_900, -3_835],
  ])("%d µs donnent %d frames, comme frames_from_us", (us, frames) => {
    expect(framesDepuisUs(us)).toBe(frames);
  });

  it("arrondit à la frame la plus proche, de part et d'autre d'une demi-frame", () => {
    // Un nombre entier de µs ne tombe jamais pile sur une demi-frame (48 × us ≢ 500 mod 1 000) :
    // 52 µs font 2,496 frames, 53 µs 2,544.
    expect(framesDepuisUs(52)).toBe(2);
    expect(framesDepuisUs(53)).toBe(3);
    expect(framesDepuisUs(-52)).toBe(-2);
    expect(framesDepuisUs(-53)).toBe(-3);
  });
});

describe("envoyerOffsets", () => {
  it("écrit une commande SetOffsets, en frames, appliquée au prochain bloc", () => {
    const sab = FileSab.creer(F.INBOX_CAPACITY, F.MOTS_COMMANDE);
    const page = new FileSab(sab, F.INBOX_CAPACITY, F.MOTS_COMMANDE);
    const worklet = new FileSab(sab, F.INBOX_CAPACITY, F.MOTS_COMMANDE);

    expect(envoyerOffsets(page, { audioUs: 30_000, videoUs: -12_000 })).toBe(true);

    const recu = new Int32Array(F.MOTS_COMMANDE);
    expect(worklet.vider(recu, 0, 1)).toBe(1);
    expect(lireCommande(recu)).toEqual({ kind: F.CMD_OFFSETS, at: 0, x: 1_440, y: -576 });
  });

  it("rend false quand la file est pleine", () => {
    const sab = FileSab.creer(1, F.MOTS_COMMANDE);
    const page = new FileSab(sab, 1, F.MOTS_COMMANDE);
    expect(envoyerOffsets(page, { audioUs: 0, videoUs: 0 })).toBe(true);
    expect(envoyerOffsets(page, { audioUs: 0, videoUs: 0 })).toBe(false);
  });
});

describe("offsetsLus", () => {
  it("relit des offsets gardés", () => {
    expect(offsetsLus({ audioUs: 7_800, videoUs: -79_900 })).toEqual({ audioUs: 7_800, videoUs: -79_900 });
  });

  it("ne garde que les deux offsets", () => {
    expect(offsetsLus({ audioUs: 1, videoUs: 2, autre: 3 })).toEqual({ audioUs: 1, videoUs: 2 });
  });

  it.each([undefined, null, "texte", {}, { audioUs: "1", videoUs: 2 }, { audioUs: 1.5, videoUs: 2 }, { audioUs: 1 }])(
    "sont nuls pour une valeur illisible : %j",
    (brut) => {
      expect(offsetsLus(brut)).toEqual({ audioUs: 0, videoUs: 0 });
    },
  );
});
