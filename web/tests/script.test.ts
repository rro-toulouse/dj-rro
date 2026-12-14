// Seam : messagesDuScript, l'outil des tests du navigateur (PRD M12, ticket 5) qui transforme un
// script.json des golden en messages de commande, par la façade (rro_script_parse) : le script n'a
// qu'une implémentation, en Rust.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { messagesDuScript } from "../e2e/script";
import * as F from "../src/moteur/format";

const WASM = new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url);
const module = () => new WebAssembly.Module(readFileSync(WASM));
const golden = (chemin: string) => readFileSync(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url), "utf8");

describe("messagesDuScript", () => {
  it("donne un message de 8 mots par commande, avec son kind et son at", () => {
    const mots = messagesDuScript(module(), golden("rewind/script.json"));

    expect(mots.length).toBe(4 * F.MOTS_COMMANDE);
    const vue = new DataView(mots.buffer, mots.byteOffset, mots.byteLength);
    const kinds = [0, 1, 2, 3].map((i) => vue.getUint32(i * 32, true));
    expect(kinds).toEqual([F.CMD_SEEK, F.CMD_PLAY, F.CMD_REWIND, F.CMD_SEEK]);
    expect(vue.getFloat64(2 * 32 + 8, true)).toBe(96_000);
    // seek de 7 s : x = 7 × 48 000 frames.
    expect(vue.getFloat64(16, true)).toBe(336_000);
  });

  it("lève l'erreur du parseur Rust", () => {
    expect(() => messagesDuScript(module(), '[{"at": 0, "cmd": "seek"}]')).toThrow("seek sans arg_us");
  });
});
