// La touche Rewind du clavier, de la touche au moteur : le vrai rro_web.wasm y reconnaît le geste de
// Rewind, comme avec une platine (docs/engine.md §4.2). Le Judge décide ensuite (ADR 0008).

import { expect, it } from "vitest";
import { Clavier, platineSurFile } from "../../src/jeu/clavier";
import { encodeur } from "../../src/moteur/commandes";
import { lireEvent } from "../../src/moteur/etat";
import * as F from "../../src/moteur/format";
import { MoteurWorklet } from "../../src/temps-reel/moteur-worklet";
import { nouveauMoteur, sabs } from "../aide";

const BLOC = 128;

/** Une seconde de lecture touche `code` tenue, après une seconde de Mix : le retard de chaque geste de
 * Rewind sur l'appui, en frames. */
function gestes(code: string): number[] {
  const { ex, engine } = nouveauMoteur();
  const json = new TextEncoder().encode('{"format": 1}');
  new Uint8Array(ex.memory.buffer, ex.rro_file_alloc(engine, F.SLOT_MIX_JSON, json.length), json.length).set(json);
  for (const slot of [F.SLOT_GREEN, F.SLOT_BLUE, F.SLOT_RED]) {
    ex.rro_audio_alloc(engine, slot, 4 * 48_000, 2);
  }
  expect(ex.rro_mix_load(engine, 0)).toBe(0);
  const { sabs: s, principal } = sabs();
  const worklet = new MoteurWorklet(ex, engine, s);
  const [gauche, droite] = [new Float32Array(BLOC), new Float32Array(BLOC)];
  const jouer = (secondes: number) => {
    for (let i = 0; i < (secondes * 48_000) / BLOC; i++) worklet.process(gauche, droite);
  };
  principal.commandes.ecrire(encodeur().play(0), 0);
  // Le Pré-roll dure 2 s.
  jouer(3);
  const events = new Int32Array(F.EVENT_CAPACITY * F.MOTS_EVENT);
  principal.evenements.vider(events, 0, F.EVENT_CAPACITY);

  new Clavier(platineSurFile(principal.commandes)).keydown({ code, repeat: false, preventDefault: () => {} });
  jouer(1);
  const n = principal.evenements.vider(events, 0, F.EVENT_CAPACITY);
  return Array.from({ length: n }, (_, k) => lireEvent(events, k * F.MOTS_EVENT))
    .filter((e) => e.kind === F.EVT_REWIND_GESTURE)
    .map((e) => e.position - 48_000);
}

it("R tenue fait un seul geste de Rewind, au bout de 100 ms", () => {
  expect(gestes("KeyR")).toEqual([4_800]);
});

it("↓, qui gratte, n'en fait pas", () => {
  expect(gestes("ArrowDown")).toEqual([]);
});
