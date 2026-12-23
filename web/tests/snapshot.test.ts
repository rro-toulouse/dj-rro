// Seam : SnapshotSab, le snapshot du moteur publié sous seqlock dans un SharedArrayBuffer (PRD
// M12, ticket 3). Le worklet publie à la fin de chaque process() ; la page lit à chaque frame.

import { describe, expect, it } from "vitest";
import { SnapshotSab } from "../src/temps-reel/snapshot";

describe("SnapshotSab", () => {
  it("rend à la lecture le dernier snapshot publié", () => {
    const sab = SnapshotSab.creer(3);
    const worklet = new SnapshotSab(sab, 3);
    const page = new SnapshotSab(sab, 3);
    const dest = new Int32Array(3);

    expect(page.lire(dest)).toBe(true);
    expect(Array.from(dest)).toEqual([0, 0, 0]);

    worklet.publier(Int32Array.of(9, 1, 2, 3), 1);
    worklet.publier(Int32Array.of(4, 5, 6), 0);

    expect(page.lire(dest)).toBe(true);
    expect(Array.from(dest)).toEqual([4, 5, 6]);
  });

  it("est vierge tant que rien n'est publié", () => {
    const sab = SnapshotSab.creer(1);
    const page = new SnapshotSab(sab, 1);
    expect(page.vierge()).toBe(true);
    new SnapshotSab(sab, 1).publier(Int32Array.of(3), 0);
    expect(page.vierge()).toBe(false);
  });

  it("refuse une lecture pendant une publication, puis la rend cohérente", () => {
    const sab = SnapshotSab.creer(2);
    const worklet = new SnapshotSab(sab, 2);
    const page = new SnapshotSab(sab, 2);
    worklet.publier(Int32Array.of(1, 1), 0);
    // Publication interrompue au milieu, telle qu'un autre thread la verrait : mot 0 = compteur de
    // séquence, impair pendant l'écriture (docs/web/files-moteur.md), puis les données.
    const brut = new Int32Array(sab);
    Atomics.add(brut, 0, 1);
    brut[2] = 7;
    const dest = Int32Array.of(-1, -1);

    expect(page.lire(dest)).toBe(false);

    brut[3] = 7;
    Atomics.add(brut, 0, 1);
    expect(page.lire(dest)).toBe(true);
    expect(Array.from(dest)).toEqual([7, 7]);
  });
});
