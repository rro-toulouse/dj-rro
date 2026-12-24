// Seam : JugePage, le Judge et la Timeline de rro_page.wasm vus de la page (PRD M13, ticket 3), sur
// le vrai binaire (`npm test` le construit d'abord) et un Mix des golden du Judge.

import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as F from "../../src/moteur/format";
import * as P from "../../src/partie/format";
import { Hud } from "../../src/jeu/hud";
import { JugePage } from "../../src/partie/juge-page";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";

// Les erreurs affichées se lisent en français (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

const WASM = new URL("../../../target/wasm32-unknown-unknown/release/rro_page.wasm", import.meta.url);
const module = new WebAssembly.Module(readFileSync(WASM));
const EXPERT = 5;
/** Les Mix des golden du Judge durent 16 s. */
const MIX = 16 * 48_000;

const chart = (partie: string, difficulte: string) =>
  readFileSync(new URL(`../../../engine/tests/golden/mixes/judge/${partie}/chart_${difficulte}.json`, import.meta.url));

/** Des Engine Events de 16 octets, comme la file les donne. */
function events(...liste: [kind: number, arg: number, position: number][]): Int32Array {
  const mots = new Int32Array(liste.length * 4);
  const vue = new DataView(mots.buffer);
  liste.forEach(([kind, arg, position], i) => {
    vue.setUint32(i * 16, kind, true);
    vue.setUint32(i * 16 + 4, arg, true);
    vue.setFloat64(i * 16 + 8, position, true);
  });
  return mots;
}

describe("JugePage", () => {
  it("lit la Timeline du Chart en tableaux plats", () => {
    const juge = JugePage.creer(module, chart("taps", "expert"), EXPERT, MIX);

    const notes = juge.notes();
    expect(notes[0]).toEqual({ kind: P.NOTE_TAP, lane: P.LANE_GREEN, direction: 0, target: 0, start: 48_000, end: 48_000 });
    expect(notes.every((n) => n.kind === P.NOTE_TAP)).toBe(true);
    expect(juge.markers()).toEqual([
      { kind: P.MARKER_TEMPO, index: 0, start: 0, beatFrames: 24_000 },
      { kind: P.MARKER_SECTION, index: 0, start: 0, beatFrames: 0 },
      { kind: P.MARKER_SECTION, index: 1, start: 384_000, beatFrames: 0 },
    ]);
  });

  it("lit les Zones avec leur type, leur Lane et leur paramètre", () => {
    const juge = JugePage.creer(module, chart("scratch", "expert"), EXPERT, MIX);

    const zones = juge.zones();

    expect(zones.length).toBeGreaterThan(0);
    expect(zones.every((z) => z.type === 0 && z.end > z.start)).toBe(true);
    expect(zones[0].zone).toBe(zones[0].type | (zones[0].lane << 8));
  });

  it("refuse un Chart invalide avec l'erreur du parseur", () => {
    const octets = new TextEncoder().encode('{"format": 2}');

    expect(() => JugePage.creer(module, octets, EXPERT, MIX)).toThrow(/format 2/);
  });

  it("juge les Engine Events et rend l'état du Judge", () => {
    const juge = JugePage.creer(module, chart("taps", "expert"), EXPERT, MIX);

    const sortie = juge.juger(events([F.EVT_BUTTON_DOWN, P.LANE_GREEN, 48_000 + 3_000]), 1, 50_000);

    expect(sortie.resultats).toEqual([{ kind: P.RESULT_GOOD, note: 0, position: 51_000, offset: 3_000 }]);
    expect(sortie.commandes).toEqual([]);
    expect(sortie.etat).toMatchObject({ score: 50, streak: 1, meilleurStreak: 1, multiplier: 1, euphoriaActive: false, resultatsJetes: 0 });
  });

  it("rend l'état de l'Euphoria Phrase en cours : en cours, ratée dès le premier Miss, puis hors", () => {
    const juge = JugePage.creer(module, chart("euphoria", "expert"), EXPERT, MIX);
    /** La Zone Euphoria de la Lane Red, avec le code des Engine Events. */
    const ZONE = 2 | (P.LANE_RED << 8);
    expect(juge.juger(events(), 0, 0).etat.euphoriaPhrase).toBe(P.PHRASE_HORS);

    const entree = juge.juger(events([F.EVT_ZONE_ENTER, ZONE, 48_000 - 100], [F.EVT_BUTTON_DOWN, P.LANE_GREEN, 48_000]), 2, 48_010);
    expect(entree.etat.euphoriaPhrase).toBe(P.PHRASE_EN_COURS);

    // La Note Blue de 1,5 s est manquée : la phrase, qui court jusqu'à 3 s, est ratée tout de suite.
    const rate = juge.juger(events(), 0, 80_000);
    expect(rate.resultats.map((r) => r.kind)).toContain(P.RESULT_MISS);
    expect(rate.etat.euphoriaPhrase).toBe(P.PHRASE_RATEE);

    expect(juge.juger(events([F.EVT_ZONE_EXIT, ZONE, 144_000]), 1, 144_000).etat.euphoriaPhrase).toBe(P.PHRASE_HORS);
  });

  it("rend les temps restants de l'Euphoria", () => {
    const juge = JugePage.creer(module, chart("euphoria", "expert"), EXPERT, MIX);
    const ZONE = 2 | (P.LANE_RED << 8);
    const active = juge.juger(events([F.EVT_ZONE_ENTER, ZONE, 100], [F.EVT_ZONE_EXIT, ZONE, 200], [F.EVT_EUPHORIA_BUTTON, 1, 300]), 3, 300);
    expect(active.etat).toMatchObject({ euphoriaActive: true, euphoriaSegments: 0, euphoriaTemps: 16 });
  });

  it("les paliers de la jauge du HUD sont ceux du Judge", () => {
    const juge = JugePage.creer(module, chart("rewind", "expert"), EXPERT, MIX);
    const hud = new Hud();
    let annonce = hud.vue();
    const montees: number[] = [];
    for (const { lane, start } of juge.notes().slice(0, 30)) {
      const { etat, resultats } = juge.juger(events([F.EVT_BUTTON_DOWN, lane, start], [F.EVT_BUTTON_UP, lane, start + 100]), 2, start + 100);
      hud.maj(resultats, etat);
      const vue = hud.vue();
      // Le multiplicateur du Judge monte à la Note qui remplit la jauge, et seulement à elle, à la valeur annoncée.
      const pleine = annonce.prochain?.notes === 7;
      expect(etat.multiplier).toBe(pleine ? annonce.prochain!.multiplicateur : annonce.multiplicateur);
      if (pleine) montees.push(etat.streak);
      annonce = vue;
    }
    expect(montees).toEqual([8, 16, 24]);
    expect(annonce).toMatchObject({ serie: 30, prochain: null });
  });

  it("juge plusieurs fois de suite, même si la mémoire du WASM grandit entre deux appels", () => {
    const juge = JugePage.creer(module, chart("taps", "expert"), EXPERT, MIX);
    juge.juger(events(), 0, 0);

    // Toutes les Notes manquées d'un coup : le Judge alloue ses résultats.
    const sortie = juge.juger(events(), 0, MIX);

    expect(sortie.resultats.length).toBe(juge.notes().length);
    expect(sortie.resultats.every((r) => r.kind === P.RESULT_MISS)).toBe(true);
    expect(sortie.etat.streak).toBe(0);
  });
});
