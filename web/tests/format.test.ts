// Le format des messages est écrit deux fois : en Rust (engine/rro-web) et en TS (src/moteur/format.ts).
// Ce test relit les constantes de la façade Rust et vérifie que le TS a les mêmes.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as format from "../src/moteur/format";

/** Constantes entières `pub const NOM: u32 | usize = valeur;` d'un fichier Rust. */
function constantesRust(chemin: string): Map<string, number> {
  const texte = readFileSync(new URL(chemin, import.meta.url), "utf8");
  const constantes = new Map<string, number>();
  for (const m of texte.matchAll(/pub const (\w+): (?:u32|usize) = ([\d_]+);/g)) {
    constantes.set(m[1], Number(m[2].replaceAll("_", "")));
  }
  return constantes;
}

describe("format des messages", () => {
  it("a les constantes de la façade Rust", () => {
    const rust = new Map([
      ...constantesRust("../../engine/rro-web/src/messages.rs"),
      ...constantesRust("../../engine/rro-web/src/lib.rs"),
    ]);
    expect(rust.size).toBeGreaterThan(30);
    const ts = format as unknown as Record<string, number>;
    for (const [nom, valeur] of rust) {
      expect(ts[nom], nom).toBe(valeur);
    }
  });

  it("a les tailles de docs/web/files-moteur.md", () => {
    expect(format.MOTS_COMMANDE * 4).toBe(32);
    expect(format.MOTS_EVENT * 4).toBe(16);
    expect(format.MOTS_SNAPSHOT * 4).toBe(144);
  });

  it("a les capacités des files de docs/web/files-moteur.md", () => {
    const doc = readFileSync(new URL("../../docs/web/files-moteur.md", import.meta.url), "utf8");
    const files = new Map(
      [...doc.matchAll(/^\| (Commands|Engine Events|Log) \| (\d+) \| (\d+) bytes \|/gm)].map((m) => [
        m[1],
        [Number(m[2]), Number(m[3])],
      ]),
    );
    expect(files).toEqual(
      new Map([
        ["Commands", [format.INBOX_CAPACITY, format.MOTS_COMMANDE * 4]],
        ["Engine Events", [format.EVENT_CAPACITY, format.MOTS_EVENT * 4]],
        // Une entrée du journal est une Commande.
        ["Log", [format.JOURNAL_FILE_CAPACITY, format.MOTS_COMMANDE * 4]],
      ]),
    );
  });
});
