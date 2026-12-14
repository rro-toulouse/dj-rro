// Seam : FileSab, la file SPSC de messages de taille fixe dans un SharedArrayBuffer (PRD M12,
// ticket 3). Le producteur et le consommateur sont deux objets sur le même SAB, comme le thread
// principal et le worklet.

import { describe, expect, it } from "vitest";
import { FileSab } from "../src/temps-reel/file";

/** Message de 2 mots dont les deux valeurs sont `n` et `-n`. */
function message(n: number): Int32Array {
  return Int32Array.of(n, -n);
}

describe("FileSab", () => {
  it("rend les messages dans l'ordre d'écriture", () => {
    const sab = FileSab.creer(4, 2);
    const producteur = new FileSab(sab, 4, 2);
    const consommateur = new FileSab(sab, 4, 2);

    expect(producteur.ecrire(message(1), 0)).toBe(true);
    expect(producteur.ecrire(message(2), 0)).toBe(true);

    const dest = new Int32Array(8);
    expect(consommateur.vider(dest, 0, 4)).toBe(2);
    expect(Array.from(dest.subarray(0, 4))).toEqual([1, -1, 2, -2]);
    expect(consommateur.vider(dest, 0, 4)).toBe(0);
  });

  it("refuse un message quand la file est pleine, puis l'accepte une fois une place lue", () => {
    const sab = FileSab.creer(2, 2);
    const producteur = new FileSab(sab, 2, 2);
    const consommateur = new FileSab(sab, 2, 2);

    expect(producteur.ecrire(message(1), 0)).toBe(true);
    expect(producteur.ecrire(message(2), 0)).toBe(true);
    expect(producteur.ecrire(message(3), 0)).toBe(false);

    const dest = new Int32Array(2);
    expect(consommateur.vider(dest, 0, 1)).toBe(1);
    expect(producteur.ecrire(message(3), 0)).toBe(true);
  });

  it("boucle sur ses places, y compris quand ses index dépassent 2^31", () => {
    const sab = FileSab.creer(4, 2);
    // En-tête documenté : mot 0 = index d'écriture, mot 1 = index de lecture.
    const entete = new Int32Array(sab, 0, 2);
    entete[0] = 0x7ffffffe;
    entete[1] = 0x7ffffffe;
    const producteur = new FileSab(sab, 4, 2);
    const consommateur = new FileSab(sab, 4, 2);
    const dest = new Int32Array(8);
    const lus: number[] = [];

    for (let tour = 0; tour < 5; tour++) {
      for (let k = 1; k <= 3; k++) {
        expect(producteur.ecrire(message(tour * 10 + k), 0)).toBe(true);
      }
      const n = consommateur.vider(dest, 0, 4);
      for (let i = 0; i < n; i++) {
        lus.push(dest[i * 2]);
      }
    }

    expect(lus).toEqual([1, 2, 3, 11, 12, 13, 21, 22, 23, 31, 32, 33, 41, 42, 43]);
  });

  it("jette et compte les messages qui ne tiennent pas, côté Engine Events", () => {
    const sab = FileSab.creer(2, 2);
    const worklet = new FileSab(sab, 2, 2);
    const principal = new FileSab(sab, 2, 2);
    const trois = Int32Array.of(1, -1, 2, -2, 3, -3);

    expect(worklet.ecrireDepuis(trois, 0, 3)).toBe(1);

    expect(principal.perdus()).toBe(1);
    const dest = new Int32Array(4);
    expect(principal.vider(dest, 0, 4)).toBe(2);
    expect(Array.from(dest)).toEqual([1, -1, 2, -2]);
  });
});

