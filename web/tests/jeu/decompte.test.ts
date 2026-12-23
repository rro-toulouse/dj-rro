// Le décompte 3, 2, 1 avant la première Note d'une Partie de Playlist : un chiffre par seconde, et un
// départ retardé quand la première Note arrive trop tôt pour les trois.

import { describe, expect, it } from "vitest";
import { Decompte, premiereNote } from "../../src/jeu/decompte";

const S = 48_000;

describe("Decompte", () => {
  it("compte les trois dernières secondes avant la première Note", () => {
    const d = new Decompte(20 * S);
    expect([-2, 0, 16.9, 17, 17.9, 18.1, 19.1, 19.9, 20, 21].map((t) => d.chiffre(t * S))).toEqual([null, null, null, 3, 3, 2, 1, 1, null, null]);
  });

  it("retarde le départ quand la première Note arrive moins de trois secondes après le début du Pré-roll", () => {
    const d = new Decompte(0.25 * S);
    expect(d.enAttente).toBe(true);
    // Figé au début du Pré-roll, il reste 2,25 s de Mix et 0,75 s d'attente.
    expect(d.chiffre(-2 * S)).toBe(3);
    expect(d.avancer(100)).toBe(false); // La première image.
    expect(d.avancer(100)).toBe(false); // Sa durée.
    for (let ms = 0; ms < 700; ms += 100) expect(d.avancer(100)).toBe(false);
    expect(d.avancer(100)).toBe(true);
    expect(d.enAttente).toBe(false);
    expect(d.avancer(100)).toBe(false);
    expect(d.chiffre(-2 * S)).toBe(3);
    expect(d.chiffre(-1 * S)).toBe(2);
    expect(d.chiffre(0)).toBe(1);
    expect(d.chiffre(0.25 * S)).toBeNull();
  });

  it("sans rien à attendre, le Play n'attend que la première image, longue à dessiner", () => {
    const d = new Decompte(1 * S);
    expect(d.enAttente).toBe(true);
    expect(d.avancer(16)).toBe(false);
    expect(d.avancer(300)).toBe(true);
    expect(d.enAttente).toBe(false);
  });

  it("une pause pendant l'attente l'abandonne : la reprise lance le Mix", () => {
    const d = new Decompte(0);
    d.partir();
    expect(d.enAttente).toBe(false);
    expect(d.avancer(5_000)).toBe(false);
  });

  it("la première image, longue à dessiner, ne raccourcit pas le 3", () => {
    const d = new Decompte(0);
    expect(d.avancer(16)).toBe(false);
    expect(d.avancer(900)).toBe(false); // La durée de la première image.
    expect(d.avancer(900)).toBe(false);
    expect(d.avancer(100)).toBe(true);
  });

  it("sur une machine lente, l'attente ne s'étire pas", () => {
    const d = new Decompte(0);
    d.avancer(16);
    d.avancer(500);
    expect(d.avancer(500)).toBe(false);
    expect(d.avancer(500)).toBe(true);
  });

  it("ne remonte pas quand la latence de sortie fait reculer la Song Position au Play", () => {
    const d = new Decompte(0);
    while (d.enAttente) d.avancer(100);
    expect(d.chiffre(-2 * S)).toBe(2);
    expect(d.chiffre(-2.02 * S)).toBe(2);
    expect(d.chiffre(-1.9 * S)).toBe(2);
    expect(d.chiffre(-0.9 * S)).toBe(1);
    // Une première Note pile à trois secondes : le 3 déjà montré ne disparaît pas.
    const pile = new Decompte(1 * S);
    expect([-2, -2.02, -1.9].map((t) => pile.chiffre(t * S))).toEqual([3, 3, 3]);
  });

  it("ne revient pas après la première Note, même si un Rewind repasse avant elle", () => {
    const d = new Decompte(5 * S);
    expect(d.chiffre(4 * S)).toBe(1);
    expect(d.chiffre(6 * S)).toBeNull();
    expect(d.chiffre(4 * S)).toBeNull();
  });
});

describe("premiereNote", () => {
  it("est le début de la Note la plus tôt, ou celui du Mix sans Note", () => {
    expect(premiereNote([{ start: 900 }, { start: 300 }, { start: 600 }])).toBe(300);
    expect(premiereNote([])).toBe(0);
  });
});
