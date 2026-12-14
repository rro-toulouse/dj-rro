// Outil des tests du navigateur (PRD M12, ticket 5) : un script.json des golden devient les messages
// de commande à mettre dans la file, par la façade (rro_script_parse). Le script n'a qu'une
// implémentation, en Rust (rro_adapters::Script). Tourne dans Node, sur une instance à part.

import * as F from "../src/moteur/format";
import type { ExportsRro } from "../src/temps-reel/moteur-worklet";

/** Les messages des commandes de `json`, 8 mots chacun, dans l'ordre du script. */
export function messagesDuScript(module: WebAssembly.Module, json: string): Int32Array {
  const ex = new WebAssembly.Instance(module, {}).exports as unknown as ExportsRro;
  const engine = ex.rro_engine_new();
  try {
    const octets = new TextEncoder().encode(json);
    const ptr = ex.rro_file_alloc(engine, F.SLOT_SCRIPT, octets.length);
    new Uint8Array(ex.memory.buffer, ptr, octets.length).set(octets);
    const n = ex.rro_script_parse(engine);
    if (n < 0) {
      const erreur = new Uint8Array(ex.memory.buffer, ex.rro_last_error(engine), ex.rro_last_error_len(engine));
      throw new Error(new TextDecoder().decode(erreur));
    }
    return new Int32Array(ex.memory.buffer, ex.rro_inbox(engine), n * F.MOTS_COMMANDE).slice();
  } finally {
    ex.rro_engine_free(engine);
  }
}

/** Les seules commandes Input du script `json`, 8 mots chacune : le Play vient du menu du jeu,
 * l'Euphoria et le Rewind du Judge (PRD M14). */
export function entreesDuScript(module: WebAssembly.Module, json: string): number[] {
  const mots = messagesDuScript(module, json);
  const gardes: number[] = [];
  for (let debut = 0; debut < mots.length; debut += F.MOTS_COMMANDE) {
    if (mots[debut] === F.CMD_INPUT) {
      gardes.push(...mots.subarray(debut, debut + F.MOTS_COMMANDE));
    }
  }
  return gardes;
}
