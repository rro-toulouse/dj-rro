// La table des noms des Stems (PRD M17, ticket 1) est écrite deux fois : en Rust
// (`STEM_EXTENSIONS` et `lane_name`, engine/rro-adapters/src/native.rs) et en TS
// (src/moteur/stems.ts). Ce test vérifie que le TS a les mêmes noms, dans le même ordre.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NOMS_DES_STEMS, stemDuFichier } from "../src/moteur/stems";

const rust = readFileSync(new URL("../../engine/rro-adapters/src/native.rs", import.meta.url), "utf8");

describe("table des noms des Stems", () => {
  it("a les extensions et les Lanes du Rust, par Lane puis par codec", () => {
    const extensions = /pub const STEM_EXTENSIONS: \[&str; \d\] = \[([^\]]*)\];/.exec(rust)![1];
    const codecs = [...extensions.matchAll(/"(\w+)"/g)].map((m) => m[1]);
    const lanes = [...rust.matchAll(/Lane::\w+ => "(\w+)",/g)].map((m) => m[1]);
    expect(lanes).toEqual(["green", "blue", "red"]);
    expect(NOMS_DES_STEMS.map((s) => s.chemin)).toEqual(lanes.flatMap((l) => codecs.map((c) => `${l}.${c}`)));
  });

  it("donne la Lane et le codec d'un chemin, rien pour un autre fichier", () => {
    expect(stemDuFichier("blue.opus")).toEqual({ lane: 1, codec: 1, chemin: "blue.opus" });
    expect(stemDuFichier("red.flac")).toEqual({ lane: 2, codec: 0, chemin: "red.flac" });
    expect(stemDuFichier("green.ogg")).toBeUndefined();
    expect(stemDuFichier("samples/green.flac")).toBeUndefined();
  });
});
