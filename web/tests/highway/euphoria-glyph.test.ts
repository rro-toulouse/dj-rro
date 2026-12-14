// Phrase Euphoria (docs/art/notes.md, fiche N7, #231), traduit de EuphoriaGlyphTests : des rails
// sur les deux bords du highway pendant toute la phrase, un portique à son entrée et un portique bas
// à sa fin. Par défaut, 2 s visibles sur 20 unités : 0,1 s = 1 unité.

import { describe, expect, it } from "vitest";
import * as EuphoriaGlyph from "../../src/highway/euphoria-glyph";
import { HighwayLayout } from "../../src/highway/highway-layout";
import type { Zone } from "../../src/highway/timeline";
import { T, zone } from "./aide";

const layout = new HighwayLayout();

function pieces(affichee: number, ...zones: Zone[]): EuphoriaGlyph.EuphoriaPiece[] {
  return piecesRatee(affichee, -1, ...zones);
}

function piecesRatee(affichee: number, ratee: number, ...zones: Zone[]): EuphoriaGlyph.EuphoriaPiece[] {
  const sortie: EuphoriaGlyph.EuphoriaPiece[] = [];
  EuphoriaGlyph.pieces(layout, zones, affichee, sortie, ratee);
  return sortie;
}

const phrase = (debut: number, fin: number) => zone("euphoria", debut, fin, "red");

describe("EuphoriaGlyph", () => {
  it("une phrase entière a un rail de chaque côté et ses deux portiques", () => {
    // De 10,5 s à 11 s, vue à 10 s : de 5 à 10 unités.
    const p = pieces(10 * T, phrase(10 * T + T / 2, 11 * T));

    const rails = p.filter((x) => x.part === "rail").sort((a, b) => a.x - b.x);
    expect(rails.map((r) => r.x)).toEqual([-1.7, 1.7]);
    for (const rail of rails) {
      expect(rail.zStart).toBeCloseTo(5, 4);
      expect(rail.zEnd).toBeCloseTo(10, 4);
    }
    const entrees = p.filter((x) => x.part === "gate");
    expect(entrees).toHaveLength(1);
    expect(entrees[0].x).toBe(0);
    expect(entrees[0].zStart).toBeCloseTo(5, 4);
    const fins = p.filter((x) => x.part === "gate-low");
    expect(fins).toHaveLength(1);
    expect(fins[0].x).toBe(0);
    expect(fins[0].zStart).toBeCloseTo(10, 4);
    expect(p.every((x) => x.index === 0)).toBe(true);
  });

  it("les rails sont bornés à la ligne de frappe et au bout du highway", () => {
    // Commencée avant la ligne, finie au-delà du bout : rails de 0 à 20, aucun portique.
    const p = pieces(10 * T, phrase(9 * T, 13 * T));

    expect(p).toHaveLength(2);
    expect(p.every((x) => x.part === "rail")).toBe(true);
    expect(p.every((x) => x.zStart === 0 && x.zEnd === 20)).toBe(true);
  });

  it("le portique d'entrée arrive seul au bout du highway", () => {
    // Commence à 11,5 s (15 unités), finit après le bout : l'entrée seule, pas la fin.
    const p = pieces(10 * T, phrase(11 * T + T / 2, 13 * T));

    expect(p.filter((x) => x.part === "gate")).toHaveLength(1);
    expect(p.filter((x) => x.part === "gate-low")).toHaveLength(0);
    expect(p.filter((x) => x.part === "rail").every((x) => x.zStart === 15 && x.zEnd === 20)).toBe(true);
  });

  it("une phrase hors de la fenêtre ne donne rien", () => {
    // Finie à la ligne de frappe, ou pas encore arrivée au bout.
    expect(pieces(10 * T, phrase(9 * T, 10 * T))).toEqual([]);
    expect(pieces(10 * T, phrase(12 * T + T / 10, 13 * T))).toEqual([]);
  });

  it("seules les Zones Euphoria ont des rails et perdent leur plaque", () => {
    const p = pieces(10 * T, zone("scratch", 10 * T, 11 * T, "green"), phrase(10 * T + T / 2, 11 * T));

    expect(p.every((x) => x.index === 1)).toBe(true);
    expect(EuphoriaGlyph.is("euphoria")).toBe(true);
    expect(EuphoriaGlyph.is("scratch")).toBe(false);
    expect(EuphoriaGlyph.is("effect")).toBe(false);
  });

  it("chaque pièce a son asset", () => {
    expect(EuphoriaGlyph.asset("rail")).toBe("SM_EuphoriaRail");
    expect(EuphoriaGlyph.asset("gate")).toBe("SM_EuphoriaGate");
    expect(EuphoriaGlyph.asset("gate-low")).toBe("SM_EuphoriaGateLow");
  });

  it("sans phrase ratée, aucune pièce n'est ratée", () => {
    expect(pieces(10 * T, phrase(10 * T + T / 2, 11 * T)).some((x) => x.missed)).toBe(false);
  });

  it("les rails et le portique de fin de la phrase ratée sont ratés, pas son entrée ni les autres phrases", () => {
    // Phrase 0 de 10,5 s à 11 s, phrase 1 de 11,2 s à 11,6 s : toutes deux entières à 10 s.
    const p = piecesRatee(10 * T, 0, phrase(10 * T + T / 2, 11 * T), phrase(11 * T + T / 5, 11 * T + (3 * T) / 5));

    const ratees = p.filter((x) => x.missed);
    expect(ratees.map((x) => x.part).sort()).toEqual(["gate-low", "rail", "rail"]);
    expect(ratees.every((x) => x.index === 0)).toBe(true);
    expect(p.find((x) => x.index === 0 && x.part === "gate")?.missed).toBe(false);
    expect(p.filter((x) => x.index === 1).some((x) => x.missed)).toBe(false);
  });

  it("la phrase en cours est la dernière commencée à la Song Position", () => {
    const zones = [phrase(10 * T, 11 * T), zone("scratch", 10 * T, 13 * T, "green"), phrase(12 * T, 13 * T)];

    expect(EuphoriaGlyph.enCours(zones, 9 * T)).toBe(-1);
    expect(EuphoriaGlyph.enCours(zones, 10 * T)).toBe(0);
    expect(EuphoriaGlyph.enCours(zones, 11 * T + T / 2)).toBe(0);
    expect(EuphoriaGlyph.enCours(zones, 12 * T + T / 2)).toBe(2);
  });
});
