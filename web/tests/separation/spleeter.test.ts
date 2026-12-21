// La Séparation (#14) : STFT, masques et recomposition autour du modèle Spleeter 4 stems. Le modèle est
// remplacé par un faux qui rend chaque entrée multipliée par une constante : les masques sont alors
// constants, et chaque Lane vaut sa part du morceau.

import { describe, expect, it } from "vitest";
import { separer, type Inferer } from "../../src/separation/spleeter";

const n = 44_100 * 13; // plus d'un bloc de 512 trames

function bruit(graine: number): Float32Array<ArrayBuffer> {
  let etat = graine;
  return Float32Array.from({ length: n }, () => {
    etat = (etat * 48_271) % 2_147_483_647;
    return etat / 2_147_483_647 - 0.5;
  });
}

/** vocals, drums, bass, other. */
const PARTS = [3, 1, 1, 2];
const faux: Inferer = async (x) => PARTS.map((k) => x.map((v) => v * k));
const total = PARTS.reduce((s, k) => s + k * k, 0);

describe("separer", () => {
  const morceau = { gauche: bruit(1), droite: bruit(2) };

  it("partage le morceau entre green (voix), blue (autre) et red (batterie et basse)", async () => {
    const lanes = await separer(morceau, faux);

    const attendu = [9 / total, 4 / total, 2 / total];
    for (const [lane, part] of attendu.entries()) {
      for (const canal of ["gauche", "droite"] as const) {
        expect(lanes[lane][canal].length).toBe(n);
        let ecart = 0;
        for (let i = 0; i < n; i++) ecart = Math.max(ecart, Math.abs(lanes[lane][canal][i] - part * morceau[canal][i]));
        expect(ecart).toBeLessThan(1e-3);
      }
    }
  });

  it("donne l'avancement, bloc par bloc", async () => {
    const vus: [number, number][] = [];
    await separer(morceau, faux, (fait, sur) => vus.push([fait, sur]));
    expect(vus).toEqual([[1, 2], [2, 2]]);
  });
});
