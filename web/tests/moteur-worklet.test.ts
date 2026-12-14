// Seam : MoteurWorklet, le cœur de process() (PRD M12, ticket 3), sur le vrai rro_web.wasm dans
// Node. Le test joue aussi le thread principal : il écrit les commandes dans la file et lit les
// Engine Events et le snapshot dans les SAB.

import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { encodeur } from "../src/moteur/commandes";
import { lireCommande, lireEvent, lireSnapshot } from "../src/moteur/etat";
import * as F from "../src/moteur/format";
import { FileSab } from "../src/temps-reel/file";
import { type ExportsRro, MoteurWorklet } from "../src/temps-reel/moteur-worklet";
import { SnapshotSab } from "../src/temps-reel/snapshot";

const WASM = new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url);
let module: WebAssembly.Module;

beforeAll(() => {
  // `npm test` construit le WASM d'abord (script pretest).
  module = new WebAssembly.Module(readFileSync(WASM));
});

/** Un moteur WASM avec un Mix de `secondes` s dont les trois Stems valent 0,25. */
function moteurAvecMix(secondes: number): { ex: ExportsRro; engine: number } {
  const ex = new WebAssembly.Instance(module, {}).exports as unknown as ExportsRro;
  const engine = ex.rro_engine_new();
  const json = new TextEncoder().encode('{"format": 1}');
  const ptr = ex.rro_file_alloc(engine, F.SLOT_MIX_JSON, json.length);
  new Uint8Array(ex.memory.buffer, ptr, json.length).set(json);
  const frames = secondes * 48_000;
  for (const slot of [F.SLOT_GREEN, F.SLOT_BLUE, F.SLOT_RED]) {
    const p = ex.rro_audio_alloc(engine, slot, frames, 2);
    new Float32Array(ex.memory.buffer, p, frames * 2).fill(0.25);
  }
  expect(ex.rro_mix_load(engine, 0)).toBe(0);
  return { ex, engine };
}

/** Les quatre SAB, et les deux côtés de chacun. */
function sabs() {
  const commandes = FileSab.creer(F.INBOX_CAPACITY, F.MOTS_COMMANDE);
  const evenements = FileSab.creer(F.EVENT_CAPACITY, F.MOTS_EVENT);
  const journal = FileSab.creer(F.JOURNAL_FILE_CAPACITY, F.MOTS_COMMANDE);
  const snapshot = SnapshotSab.creer(F.MOTS_SNAPSHOT);
  return {
    sabs: { commandes, evenements, journal, snapshot },
    principal: {
      commandes: new FileSab(commandes, F.INBOX_CAPACITY, F.MOTS_COMMANDE),
      evenements: new FileSab(evenements, F.EVENT_CAPACITY, F.MOTS_EVENT),
      journal: new FileSab(journal, F.JOURNAL_FILE_CAPACITY, F.MOTS_COMMANDE),
      snapshot: new SnapshotSab(snapshot, F.MOTS_SNAPSHOT),
    },
  };
}

describe("MoteurWorklet", () => {
  it("joue le Mix sur une commande Play reçue par la file, et publie sa fin", () => {
    const { ex, engine } = moteurAvecMix(1);
    const { sabs: s, principal } = sabs();
    const worklet = new MoteurWorklet(ex, engine, s);
    const cmd = encodeur();
    expect(principal.commandes.ecrire(cmd.play(0), 0)).toBe(true);

    const gauche = new Float32Array(128);
    const droite = new Float32Array(128);
    let crete = 0;
    const events = new Int32Array(F.EVENT_CAPACITY * F.MOTS_EVENT);
    const fins: number[] = [];
    // Pré-roll de 2 s, puis le Mix de 1 s.
    for (let bloc = 0; bloc < (3.5 * 48_000) / 128; bloc++) {
      worklet.process(gauche, droite);
      for (let i = 0; i < 128; i++) {
        crete = Math.max(crete, Math.abs(gauche[i]), Math.abs(droite[i]));
      }
      const n = principal.evenements.vider(events, 0, F.EVENT_CAPACITY);
      for (let k = 0; k < n; k++) {
        const e = lireEvent(events, k * F.MOTS_EVENT);
        if (e.kind === F.EVT_MIX_ENDED) {
          fins.push(e.position);
        }
      }
    }

    expect(crete).toBeGreaterThan(0.1);
    expect(fins).toEqual([48_000]);
    const mots = new Int32Array(F.MOTS_SNAPSHOT);
    expect(principal.snapshot.lire(mots)).toBe(true);
    const snap = lireSnapshot(mots);
    expect(snap.state).toBe(F.STATE_ENDED);
    expect(snap.outputClock).toBe(Math.ceil((3.5 * 48_000) / 128) * 128);
  });

  it("applique l'état d'input reçu, Crossfader et boutons compris", () => {
    const { ex, engine } = moteurAvecMix(1);
    const { sabs: s, principal } = sabs();
    const worklet = new MoteurWorklet(ex, engine, s);
    const cmd = encodeur();
    principal.commandes.ecrire(
      cmd.input(0, { buttons: 0b11, platterSpeed: 0.5, crossfader: -0.75, effectsDial: 0 }),
      0,
    );

    worklet.process(new Float32Array(128), new Float32Array(128));

    const mots = new Int32Array(F.MOTS_SNAPSHOT);
    principal.snapshot.lire(mots);
    const snap = lireSnapshot(mots);
    expect(snap.buttons).toBe(0b11);
    expect(snap.platterSpeed).toBe(0.5);
    expect(snap.crossfaderPosition).toBe(-0.75);
    expect(snap.outputClock).toBe(128);
  });

  it("publie la latence de sortie appliquée", () => {
    const { ex, engine } = moteurAvecMix(1);
    const { sabs: s, principal } = sabs();
    const worklet = new MoteurWorklet(ex, engine, s);
    principal.commandes.ecrire(encodeur().latenceSortie(0, 1_200), 0);

    worklet.process(new Float32Array(128), new Float32Array(128));

    const mots = new Int32Array(F.MOTS_SNAPSHOT);
    principal.snapshot.lire(mots);
    expect(lireSnapshot(mots).outputLatency).toBe(1_200);
  });

  it("journalise une commande à at = 0 à l'Output Clock du bloc qui l'applique (PRD M16, #288)", () => {
    const { ex, engine } = moteurAvecMix(1);
    const { sabs: s, principal } = sabs();
    const worklet = new MoteurWorklet(ex, engine, s);
    const gauche = new Float32Array(128);
    const droite = new Float32Array(128);
    for (let bloc = 0; bloc < 10; bloc++) {
      worklet.process(gauche, droite);
    }
    const etat = { buttons: 0b101, platterSpeed: 0.5, crossfader: -0.75, effectsDial: 0.25 };
    principal.commandes.ecrire(encodeur().input(0, etat), 0);

    worklet.process(gauche, droite);
    worklet.process(gauche, droite);

    const mots = new Int32Array(4 * F.MOTS_COMMANDE);
    expect(principal.journal.vider(mots, 0, 4)).toBe(1);
    expect(lireCommande(mots, 0)).toEqual({ kind: F.CMD_INPUT, word: 0b101, at: 1280, x: 0.5, y: -0.75, z: 0.25 });
    expect(principal.journal.perdus()).toBe(0);
  });

  it("compte les entrées du journal perdues quand sa file est pleine", () => {
    const { ex, engine } = moteurAvecMix(1);
    const { sabs: s, principal } = sabs();
    const worklet = new MoteurWorklet(ex, engine, s);
    const cmd = encodeur();
    const gauche = new Float32Array(128);
    const droite = new Float32Array(128);
    // Personne ne vide le journal : 256 commandes par bloc, la file en tient JOURNAL_FILE_CAPACITY.
    const blocs = F.JOURNAL_FILE_CAPACITY / F.INBOX_CAPACITY + 1;
    for (let bloc = 0; bloc < blocs; bloc++) {
      for (let i = 0; i < F.INBOX_CAPACITY; i++) {
        principal.commandes.ecrire(cmd.pause(0), 0);
      }
      worklet.process(gauche, droite);
    }

    expect(principal.journal.perdus()).toBe(F.INBOX_CAPACITY);
  });
});
