// La disposition de rro_page.wasm est écrite deux fois : en Rust (engine/rro-page) et en TS
// (src/partie/format.ts). Ce test relit les constantes de la façade Rust et vérifie que le TS a les
// mêmes, comme tests/format.test.ts pour rro-web.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as moteur from "../../src/moteur/format";
import * as format from "../../src/partie/format";

/** Constantes entières `pub const NOM: u32 | usize = valeur;` d'un fichier Rust. */
function constantesRust(chemin: string): Map<string, number> {
  const texte = readFileSync(new URL(chemin, import.meta.url), "utf8");
  const constantes = new Map<string, number>();
  for (const m of texte.matchAll(/pub const (\w+): (?:u32|usize) = ([\d_]+);/g)) {
    constantes.set(m[1], Number(m[2].replaceAll("_", "")));
  }
  return constantes;
}

describe("format de rro_page.wasm", () => {
  it("a les constantes de la façade Rust", () => {
    const rust = new Map([
      ...constantesRust("../../../engine/rro-page/src/messages.rs"),
      ...constantesRust("../../../engine/rro-page/src/lib.rs"),
    ]);
    expect(rust.size).toBeGreaterThan(25);
    const ts = format as unknown as Record<string, number>;
    for (const [nom, valeur] of rust) {
      expect(ts[nom], nom).toBe(valeur);
    }
  });

  it("transmet les commandes du Judge avec les codes du moteur, et lit ses Engine Events", () => {
    expect(format.CMD_EUPHORIA).toBe(moteur.CMD_EUPHORIA);
    expect(format.CMD_REWIND).toBe(moteur.CMD_REWIND);
    expect(format.EVENT_CAPACITY).toBe(moteur.EVENT_CAPACITY);
    expect(format.OCTETS_EVENT).toBe(moteur.MOTS_EVENT * 4);
  });

  it("a les tailles de docs/web/page.md", () => {
    expect([
      format.OCTETS_EVENT,
      format.OCTETS_NOTE,
      format.OCTETS_ZONE,
      format.OCTETS_MARKER,
      format.OCTETS_RESULTAT,
      format.OCTETS_COMMANDE,
      format.OCTETS_ETAT,
    ]).toEqual([16, 32, 24, 24, 24, 8, 56]);
  });
});
