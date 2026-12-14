// Cœur du processeur de l'AudioWorklet (PRD M12, ADR 0014) : à chaque process(), les commandes
// reçues passent de la file du SAB à l'inbox de la façade WASM, le moteur rend le bloc, puis les
// Engine Events, le journal des commandes appliquées et le snapshot sont publiés dans leurs SAB.
//
// Les vues sur la mémoire du WASM sont créées dans le constructeur, une fois le Mix chargé : la
// mémoire ne grandit plus ensuite, et rien n'alloue dans process(). Changer de Mix, c'est un
// nouveau moteur, donc un nouveau MoteurWorklet (PRD M12).

import {
  BLOC_WORKLET,
  EVENT_CAPACITY,
  INBOX_CAPACITY,
  JOURNAL_CAPACITY,
  JOURNAL_FILE_CAPACITY,
  MOTS_COMMANDE,
  MOTS_EVENT,
  MOTS_SNAPSHOT,
} from "../moteur/format";
import { FileSab } from "./file";
import { SnapshotSab } from "./snapshot";

/** Exports de rro_web.wasm (engine/rro-web/src/lib.rs). Les pointeurs sont des octets dans `memory`. */
export interface ExportsRro {
  memory: WebAssembly.Memory;
  rro_engine_new(): number;
  rro_engine_free(engine: number): void;
  rro_file_alloc(engine: number, slot: number, len: number): number;
  rro_audio_alloc(engine: number, slot: number, frames: number, channels: number): number;
  rro_mix_load(engine: number, difficulty: number): number;
  rro_script_parse(engine: number): number;
  rro_last_error(engine: number): number;
  rro_last_error_len(engine: number): number;
  rro_inbox(engine: number): number;
  rro_submit(engine: number, count: number): number;
  rro_render(engine: number, frames: number): number;
  rro_left(engine: number): number;
  rro_right(engine: number): number;
  rro_events(engine: number): number;
  rro_journal(engine: number): number;
  rro_journal_len(engine: number): number;
  rro_snapshot(engine: number): number;
}

/** Les SAB partagés avec le thread principal. */
export interface SabsMoteur {
  commandes: SharedArrayBuffer;
  evenements: SharedArrayBuffer;
  /** Journal des commandes appliquées, du worklet vers le thread principal. */
  journal: SharedArrayBuffer;
  snapshot: SharedArrayBuffer;
}

export class MoteurWorklet {
  private readonly ex: ExportsRro;
  private readonly engine: number;
  private readonly commandes: FileSab;
  private readonly evenements: FileSab;
  private readonly journal: FileSab;
  private readonly snapshot: SnapshotSab;
  private readonly inbox: Int32Array;
  private readonly events: Int32Array;
  private readonly appliquees: Int32Array;
  private readonly snap: Int32Array;
  private readonly gauche: Float32Array;
  private readonly droite: Float32Array;

  constructor(ex: ExportsRro, engine: number, sabs: SabsMoteur) {
    this.ex = ex;
    this.engine = engine;
    this.commandes = new FileSab(sabs.commandes, INBOX_CAPACITY, MOTS_COMMANDE);
    this.evenements = new FileSab(sabs.evenements, EVENT_CAPACITY, MOTS_EVENT);
    this.journal = new FileSab(sabs.journal, JOURNAL_FILE_CAPACITY, MOTS_COMMANDE);
    this.snapshot = new SnapshotSab(sabs.snapshot, MOTS_SNAPSHOT);
    const memoire = ex.memory.buffer;
    this.inbox = new Int32Array(memoire, ex.rro_inbox(engine), INBOX_CAPACITY * MOTS_COMMANDE);
    this.events = new Int32Array(memoire, ex.rro_events(engine), EVENT_CAPACITY * MOTS_EVENT);
    this.appliquees = new Int32Array(memoire, ex.rro_journal(engine), JOURNAL_CAPACITY * MOTS_COMMANDE);
    this.snap = new Int32Array(memoire, ex.rro_snapshot(engine), MOTS_SNAPSHOT);
    this.gauche = new Float32Array(memoire, ex.rro_left(engine), BLOC_WORKLET);
    this.droite = new Float32Array(memoire, ex.rro_right(engine), BLOC_WORKLET);
  }

  /** Rend un bloc de 128 frames dans `gauche` et `droite`. */
  process(gauche: Float32Array, droite: Float32Array): void {
    const n = this.commandes.vider(this.inbox, 0, INBOX_CAPACITY);
    if (n > 0) {
      this.ex.rro_submit(this.engine, n);
    }
    const events = this.ex.rro_render(this.engine, BLOC_WORKLET);
    gauche.set(this.gauche);
    droite.set(this.droite);
    this.evenements.ecrireDepuis(this.events, 0, events);
    this.journal.ecrireDepuis(this.appliquees, 0, this.ex.rro_journal_len(this.engine));
    this.snapshot.publier(this.snap, 0);
  }
}
