// Aides des tests de la platine Wii : les captures WebHID de M10 et le vrai rro_web.wasm.

import { readFileSync } from "node:fs";

const WASM = new URL("../../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url);
let module: WebAssembly.Module | undefined;

/** rro_web.wasm, compilé une fois (`npm test` le construit d'abord). */
export function moduleRro(): WebAssembly.Module {
  module ??= new WebAssembly.Module(readFileSync(WASM));
  return module;
}

export interface LigneCapture {
  tUs: number;
  /** Les 6 octets de l'extension. */
  ext: number[];
}

/** La capture `engine/tests/hardware/wii/webhid/<nom>.jsonl`. */
export function capture(nom: string): LigneCapture[] {
  const texte = readFileSync(new URL(`../../../engine/tests/hardware/wii/webhid/${nom}.jsonl`, import.meta.url), "utf8");
  return texte
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => {
      const { t_us, ext } = JSON.parse(l) as { t_us: number; ext: string };
      return { tUs: t_us, ext: ext.split(" ").map((o) => parseInt(o, 16)) };
    });
}

/** Les `data` d'un rapport 0x32 tel que WebHID les donne : boutons de la Wiimote, puis 8 octets
 * d'extension dont les 6 de la platine, complétés à 21 octets. */
export function donnees32(ext: readonly number[]): Uint8Array {
  const data = new Uint8Array(21);
  data.set(ext, 2);
  return data;
}
