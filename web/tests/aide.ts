// Aides des tests qui font tourner le vrai rro_web.wasm dans Node (`npm test` le construit d'abord).

import { readFileSync } from "node:fs";
import * as F from "../src/moteur/format";
import { FileSab } from "../src/temps-reel/file";
import type { ExportsRro } from "../src/temps-reel/moteur-worklet";
import { SnapshotSab } from "../src/temps-reel/snapshot";

const WASM = new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url);
let module: WebAssembly.Module | undefined;

/** Un moteur neuf, dans une instance neuve du module. */
export function nouveauMoteur(): { ex: ExportsRro; engine: number } {
  module ??= new WebAssembly.Module(readFileSync(WASM));
  const ex = new WebAssembly.Instance(module, {}).exports as unknown as ExportsRro;
  return { ex, engine: ex.rro_engine_new() };
}

/** Les quatre SAB, et le côté thread principal de chacun. */
export function sabs() {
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
