// Le HUD et l'écran de fin (PRD M14, ticket 4), repris de HudView (Unity) : score, série,
// multiplicateur, charges de Rewind, jauge d'Euphoria et dernier jugement ; à la fin, le score, le
// nombre de jugements par type et le meilleur streak. Les vues donnent des nombres et des clés du
// catalogue `partie` (PRD M18) : les composants les écrivent dans la langue du joueur.

import { describe, expect, it } from "vitest";
import { Bilan, DUREE_PERTE, EUPHORIA_MAX_SEGMENTS, Hud, POINTS_COURBE, REWIND_MAX_CHARGES } from "../../src/jeu/hud";
import * as P from "../../src/partie/format";
import type { EtatJuge, Resultat } from "../../src/partie/partie";

const etat = (e: Partial<EtatJuge> = {}): EtatJuge => ({
  score: 0,
  streak: 0,
  multiplier: 1,
  euphoriaSegments: 0,
  euphoriaActive: false,
  rewindCharges: 0,
  replaying: false,
  resultatsJetes: 0,
  meilleurStreak: 0,
  euphoriaPhrase: 0,
  euphoriaTemps: 0,
  ...e,
});

const r = (kind: number, note = 0): Resultat => ({ kind, note, position: 0, offset: 0 });

describe("Hud", () => {
  it("est vide avant le premier état du Judge", () => {
    expect(new Hud().vue()).toEqual({
      score: 0,
      serie: 0,
      multiplicateur: 1,
      palier: 0,
      monte: false,
      prochain: { multiplicateur: 2, notes: 0 },
      suspendue: false,
      perte: null,
      rewind: 0,
      rewindMax: REWIND_MAX_CHARGES,
      crans: 0,
      rappel: false,
      euphoria: 0,
      jauge: 0,
      euphoriaMax: EUPHORIA_MAX_SEGMENTS,
      titreEuphoria: "partie.euphoria",
      euphoriaActive: false,
      jugement: null,
    });
  });

  it("affiche l'état du Judge", () => {
    const hud = new Hud();
    hud.maj([], etat({ score: 1100, streak: 7, multiplier: 2, euphoriaSegments: 2, rewindCharges: 1 }));
    expect(hud.vue()).toMatchObject({ score: 1100, serie: 7, multiplicateur: 2, rewind: 1, euphoria: 2 });
  });

  it("titre la jauge « Euphoria ! » pendant l'Euphoria", () => {
    const hud = new Hud();
    hud.maj([], etat({ euphoriaActive: true }));
    expect(hud.vue()).toMatchObject({ titreEuphoria: "partie.euphoria.active", euphoriaActive: true });
  });

  it("la jauge montre les segments, puis se vide au fil des temps de l'Euphoria", () => {
    const hud = new Hud();
    hud.maj([], etat({ euphoriaSegments: 2 }));
    expect(hud.vue()).toMatchObject({ jauge: 2, euphoria: 2 });
    // Activée, elle dépense ses deux segments : 32 temps.
    hud.maj([], etat({ euphoriaActive: true, euphoriaTemps: 32 }));
    expect(hud.vue()).toMatchObject({ jauge: 2, euphoria: 0 });
    // Un segment gagné entre-temps est montré à part : la jauge ne remonte pas.
    hud.maj([], etat({ euphoriaActive: true, euphoriaTemps: 20, euphoriaSegments: 1 }));
    expect(hud.vue()).toMatchObject({ jauge: 1.25, euphoria: 1 });
    hud.maj([], etat({ euphoriaSegments: 1 }));
    expect(hud.vue()).toMatchObject({ jauge: 1, euphoria: 1 });
  });

  it("garde le dernier des jugements comme dernier jugement affiché, jusqu'au suivant", () => {
    const hud = new Hud();
    hud.maj([r(P.RESULT_GOOD), r(P.RESULT_PERFECT)], etat());
    expect(hud.vue().jugement).toBe("partie.jugement.perfect");
    hud.maj([], etat());
    expect(hud.vue().jugement).toBe("partie.jugement.perfect");
    hud.maj([r(P.RESULT_HOLD_BROKEN)], etat());
    expect(hud.vue().jugement).toBe("partie.jugement.holdBroken");
  });
});

describe("Rewind Charge dans le HUD", () => {
  const PRETE = { rewindCharges: 1 };
  /** Un HUD dont la série vaut 5, avec une Rewind Charge prête. */
  const enSerie = () => {
    const hud = new Hud();
    hud.maj([r(P.RESULT_PERFECT)], etat({ ...PRETE, streak: 5 }));
    return hud;
  };

  it.each([
    ["Miss", P.RESULT_MISS],
    ["Stray", P.RESULT_STRAY],
  ])("rappelle la charge pendant 3 s quand un %s casse la série", (_, kind) => {
    const hud = enSerie();
    expect(hud.vue().rappel).toBe(false);
    hud.maj([r(kind)], etat(PRETE));
    expect(hud.vue().rappel).toBe(true);
    hud.maj([], etat(PRETE), { dt: 2_900 });
    expect(hud.vue().rappel).toBe(true);
    hud.maj([], etat(PRETE), { dt: 100 });
    expect(hud.vue().rappel).toBe(false);
  });

  it("ne rappelle rien sans charge, ni après une Note tenue rompue", () => {
    const sans = new Hud();
    sans.maj([], etat({ streak: 5 }));
    sans.maj([r(P.RESULT_MISS)], etat());
    expect(sans.vue().rappel).toBe(false);
    const rompue = enSerie();
    rompue.maj([r(P.RESULT_HOLD_BROKEN)], etat({ ...PRETE, streak: 5 }));
    expect(rompue.vue().rappel).toBe(false);
  });

  it("attend une nouvelle Note réussie avant un autre rappel", () => {
    const hud = enSerie();
    hud.maj([r(P.RESULT_MISS)], etat(PRETE));
    // Un raté de plus ne prolonge pas le rappel, et n'en refait pas un.
    hud.maj([r(P.RESULT_MISS)], etat(PRETE), { dt: 2_000 });
    hud.maj([r(P.RESULT_STRAY)], etat(PRETE), { dt: 1_000 });
    expect(hud.vue().rappel).toBe(false);
    hud.maj([r(P.RESULT_GOOD)], etat({ ...PRETE, streak: 1 }));
    hud.maj([r(P.RESULT_MISS)], etat(PRETE));
    expect(hud.vue().rappel).toBe(true);
  });

  it("voit une série qui commence, casse et reprend dans le même tick", () => {
    const hud = new Hud();
    hud.maj([], etat(PRETE));
    hud.maj([r(P.RESULT_PERFECT), r(P.RESULT_MISS), r(P.RESULT_PERFECT)], etat({ ...PRETE, streak: 1 }));
    expect(hud.vue().rappel).toBe(true);
  });

  it("retire le rappel dès que le Rewind part, et n'en montre aucun dans le passage rejoué", () => {
    const hud = enSerie();
    hud.maj([r(P.RESULT_MISS)], etat(PRETE));
    hud.maj([], etat());
    expect(hud.vue()).toMatchObject({ rappel: false, rewind: 0 });
    // Le Miss d'un passage rejoué ne touche pas à la série.
    const rejoue = enSerie();
    rejoue.maj([r(P.RESULT_MISS)], etat({ ...PRETE, streak: 5, replaying: true }));
    expect(rejoue.vue().rappel).toBe(false);
  });

  it("oublie le rappel à la pause : il ne revient pas à la reprise", () => {
    const hud = enSerie();
    hud.maj([r(P.RESULT_MISS)], etat(PRETE));
    hud.maj([], etat(PRETE), { pause: true });
    hud.maj([], etat(PRETE));
    expect(hud.vue().rappel).toBe(false);
  });

  it("le disque avance d'un cran par temps, tant que la charge est prête", () => {
    const hud = new Hud();
    hud.maj([], etat(), { temps: 4 });
    expect(hud.vue().crans).toBe(0);
    hud.maj([], etat(PRETE), { temps: 1 });
    hud.maj([], etat({ ...PRETE, euphoriaActive: true }), { temps: 2 });
    expect(hud.vue().crans).toBe(3);
    hud.maj([], etat(), { temps: 1 });
    expect(hud.vue().crans).toBe(3);
  });
});

describe("jauge du prochain multiplicateur", () => {
  const PALIERS = [1, 2, 3, 4];
  /** L'état du Judge à la série `streak`. */
  const serie = (streak: number, e: Partial<EtatJuge> = {}) =>
    etat({ streak, multiplier: PALIERS[Math.min(3, Math.floor(streak / 8))] * (e.euphoriaActive || e.replaying ? 2 : 1), ...e });
  /** Un HUD arrivé à la série `streak`. */
  const a = (streak: number, e: Partial<EtatJuge> = {}) => {
    const hud = new Hud();
    hud.maj([], serie(streak, e));
    return hud;
  };

  it.each([
    [0, 2, 0],
    [7, 2, 7],
    [8, 3, 0],
    [16, 4, 0],
    [23, 4, 7],
  ])("à la série %i, x%i se remplit, avec %i Notes sur huit", (streak, multiplicateur, notes) => {
    expect(a(streak).vue().prochain).toEqual({ multiplicateur, notes });
  });

  it("disparaît au multiplicateur le plus haut", () => {
    expect(a(24).vue().prochain).toBeNull();
    expect(a(300).vue().prochain).toBeNull();
  });

  it("montre la vraie valeur du prochain quand le multiplicateur est doublé, sans perte ni montée à la fin", () => {
    const hud = a(12);
    hud.maj([], serie(12, { euphoriaActive: true }));
    expect(hud.vue()).toMatchObject({ multiplicateur: 4, prochain: { multiplicateur: 6, notes: 4 }, suspendue: false });
    hud.maj([], serie(12));
    expect(hud.vue()).toMatchObject({ multiplicateur: 2, prochain: { multiplicateur: 3, notes: 4 }, perte: null, monte: false });
  });

  it("est suspendue pendant le passage rejoué", () => {
    const hud = a(12, { replaying: true });
    expect(hud.vue()).toMatchObject({ suspendue: true, prochain: { multiplicateur: 6, notes: 4 } });
    hud.maj([r(P.RESULT_MISS)], serie(12, { replaying: true }));
    expect(hud.vue()).toMatchObject({ perte: null, prochain: { notes: 4 } });
  });

  it("un accord qui franchit un palier fait monter le multiplicateur et garde la Note en plus", () => {
    const hud = a(7);
    expect(hud.vue()).toMatchObject({ palier: 0, monte: false });
    hud.maj([r(P.RESULT_PERFECT), r(P.RESULT_GOOD)], serie(9));
    expect(hud.vue()).toMatchObject({ palier: 1, monte: true, prochain: { multiplicateur: 3, notes: 1 } });
  });

  it.each([
    ["Miss", P.RESULT_MISS],
    ["Stray", P.RESULT_STRAY],
  ])("un %s vide ce qui était rempli, et montre le multiplicateur perdu", (_, kind) => {
    const hud = a(13);
    hud.maj([r(kind)], serie(0));
    expect(hud.vue()).toMatchObject({ multiplicateur: 1, monte: false, perte: { multiplicateur: 2, prochain: 3, notes: 5 } });
    hud.maj([], serie(0), { dt: DUREE_PERTE / 2 });
    expect(hud.vue().perte).toEqual({ multiplicateur: 2, prochain: 3, notes: 2.5 });
    hud.maj([], serie(0), { dt: DUREE_PERTE / 2 });
    expect(hud.vue()).toMatchObject({ perte: null, prochain: { multiplicateur: 2, notes: 0 } });
  });

  it("sans palier perdu, seule la jauge se vide", () => {
    const hud = a(5);
    hud.maj([r(P.RESULT_MISS)], serie(0));
    expect(hud.vue().perte).toEqual({ multiplicateur: null, prochain: 2, notes: 5 });
  });

  it("pile sur un palier, la jauge est vide mais le multiplicateur perdu se montre", () => {
    const hud = a(16);
    hud.maj([r(P.RESULT_MISS)], serie(0));
    expect(hud.vue().perte).toEqual({ multiplicateur: 3, prochain: 4, notes: 0 });
  });

  it("au plus haut, une jauge pleine se vide ; en Euphoria, avec les valeurs doublées", () => {
    const hud = a(40);
    hud.maj([r(P.RESULT_MISS)], serie(0));
    expect(hud.vue().perte).toEqual({ multiplicateur: 4, prochain: 4, notes: 8 });
    const double = a(18, { euphoriaActive: true });
    double.maj([r(P.RESULT_MISS)], serie(0, { euphoriaActive: true }));
    expect(double.vue().perte).toEqual({ multiplicateur: 6, prochain: 8, notes: 2 });
  });

  it("compte les Notes du tick qui casse la série, et ne perd rien sans série", () => {
    const hud = a(7);
    hud.maj([r(P.RESULT_PERFECT), r(P.RESULT_MISS), r(P.RESULT_GOOD)], serie(1));
    expect(hud.vue()).toMatchObject({ perte: { multiplicateur: 2, prochain: 3, notes: 0 }, prochain: { notes: 1 } });
    const vide = a(0);
    vide.maj([r(P.RESULT_MISS)], serie(0));
    expect(vide.vue().perte).toBeNull();
  });
});

describe("Bilan", () => {
  it("garde la montée du score du début à la fin, en taille bornée", () => {
    const bilan = new Bilan();
    for (let i = 0; i < 10_000; i++) bilan.maj([], etat({ score: i }));
    expect(bilan.courbe.length).toBeLessThan(POINTS_COURBE);
    expect(bilan.courbe[0]).toBe(0);
    expect(bilan.courbe.at(-1)).toBeGreaterThan(9_900);
    const pas = bilan.courbe[1];
    expect(bilan.courbe.every((s, i) => s === i * pas)).toBe(true);
  });

  it("compte les jugements par type et garde le meilleur streak", () => {
    const bilan = new Bilan();
    bilan.maj([r(P.RESULT_PERFECT), r(P.RESULT_PERFECT), r(P.RESULT_GOOD)], etat({ score: 300, streak: 3, meilleurStreak: 3 }));
    bilan.maj([r(P.RESULT_MISS), r(P.RESULT_STRAY, -1)], etat({ score: 300, streak: 0, meilleurStreak: 3 }));
    bilan.maj([r(P.RESULT_HOLD_COMPLETE), r(P.RESULT_HOLD_BROKEN)], etat({ score: 450, streak: 1, meilleurStreak: 3 }));
    expect(bilan.vue()).toEqual({
      score: 450,
      meilleurStreak: 3,
      jugements: [
        { id: "Perfect", cle: "partie.jugement.perfect", nombre: 2 },
        { id: "Good", cle: "partie.jugement.good", nombre: 1 },
        { id: "Miss", cle: "partie.jugement.miss", nombre: 1 },
        { id: "Stray", cle: "partie.jugement.stray", nombre: 1 },
        { id: "HoldComplete", cle: "partie.jugement.holdComplete", nombre: 1 },
        { id: "HoldBroken", cle: "partie.jugement.holdBroken", nombre: 1 },
      ],
    });
  });

  it("garde le meilleur streak du Judge, même quand la série retombe entre deux ticks (#310)", () => {
    // Machine lente : un seul tick voit trois Perfect puis un Stray ; le streak y est déjà retombé.
    const bilan = new Bilan();
    bilan.maj(
      [r(P.RESULT_PERFECT), r(P.RESULT_PERFECT), r(P.RESULT_PERFECT), r(P.RESULT_STRAY, -1)],
      etat({ score: 300, streak: 0, meilleurStreak: 3 }),
    );
    bilan.maj([r(P.RESULT_PERFECT)], etat({ score: 400, streak: 1, meilleurStreak: 3 }));
    expect(bilan.vue().meilleurStreak).toBe(3);
  });

  it("est à zéro sans jugement", () => {
    const vue = new Bilan().vue();
    expect(vue.score).toBe(0);
    expect(vue.meilleurStreak).toBe(0);
    expect(vue.jugements.every((j) => j.nombre === 0)).toBe(true);
  });
});
