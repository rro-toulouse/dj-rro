// Chargement d'un Mix côté worklet (PRD M12, ticket 4), hors de process() : il alloue et grandit la
// mémoire du WASM, ce que process() ne fait jamais. Le MoteurWorklet est créé ensuite, sur la
// mémoire définitive.

import type { MessageChargement } from "../moteur/chargement";
import type { ExportsRro } from "../temps-reel/moteur-worklet";

/** Écrit le Mix de `message` dans le moteur et le charge. Renvoie `null`, ou l'erreur du moteur. */
export function chargerMix(ex: ExportsRro, engine: number, message: MessageChargement): string | null {
  for (const { slot, octets } of message.fichiers) {
    const ptr = ex.rro_file_alloc(engine, slot, octets.byteLength);
    // Une allocation peut grandir la mémoire : la vue est prise après.
    new Uint8Array(ex.memory.buffer, ptr, octets.byteLength).set(new Uint8Array(octets));
  }
  for (const { slot, frames, canaux } of message.audios) {
    const n = canaux.length;
    const ptr = ex.rro_audio_alloc(engine, slot, frames, n);
    const entrelace = new Float32Array(ex.memory.buffer, ptr, frames * n);
    for (let c = 0; c < n; c++) {
      const canal = canaux[c];
      for (let i = 0; i < frames; i++) {
        entrelace[i * n + c] = canal[i];
      }
    }
  }
  if (ex.rro_mix_load(engine, message.difficulte) === 0) {
    return null;
  }
  const ptr = ex.rro_last_error(engine);
  return utf8(new Uint8Array(ex.memory.buffer, ptr, ex.rro_last_error_len(engine)));
}

/** Décode de l'UTF-8 : l'AudioWorkletGlobalScope n'a pas de TextDecoder. */
function utf8(octets: Uint8Array): string {
  let texte = "";
  for (let i = 0; i < octets.length; ) {
    const o = octets[i];
    const n = o < 0x80 ? 1 : o < 0xe0 ? 2 : o < 0xf0 ? 3 : 4;
    let point = n === 1 ? o : o & (0xff >> (n + 1));
    for (let k = 1; k < n; k++) {
      point = (point << 6) | (octets[i + k] & 0x3f);
    }
    texte += String.fromCodePoint(point);
    i += n;
  }
  return texte;
}
