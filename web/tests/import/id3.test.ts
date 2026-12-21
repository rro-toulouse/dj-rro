// Le titre et l'artiste des tags ID3v2 d'un mp3, pour préremplir un Import (#12).

import { describe, expect, it } from "vitest";
import { lireTags } from "../../src/import/id3";

const synchsafe = (n: number) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
const entier = (n: number) => [(n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

function tag(version: 3 | 4, frames: [string, number, number[]][]): Blob {
  const corps = frames.flatMap(([id, codage, texte]) => [
    ...ascii(id),
    ...(version === 4 ? synchsafe : entier)(texte.length + 1),
    0,
    0,
    codage,
    ...texte,
  ]);
  return new Blob([new Uint8Array([...ascii("ID3"), version, 0, 0, ...synchsafe(corps.length + 10), ...corps, ...new Array<number>(10).fill(0), 255, 251])]);
}

describe("lireTags", () => {
  it("lit TIT2 et TPE1 d'ID3v2.3, en latin1 et en UTF-16", async () => {
    const utf16 = [255, 254, ...[..."Été"].flatMap((c) => [c.charCodeAt(0), 0]), 0, 0];
    expect(await lireTags(tag(3, [["TIT2", 1, utf16], ["TPE1", 0, [0xc9, ...ascii("lan")]]]))).toEqual({ titre: "Été", artiste: "Élan" });
  });

  it("lit ID3v2.4 en UTF-8, et ignore les autres frames", async () => {
    const titre = [...new TextEncoder().encode("Nuit ✦".repeat(30))];
    expect(await lireTags(tag(4, [["TALB", 3, ascii("Album")], ["TIT2", 3, titre]]))).toEqual({ titre: "Nuit ✦".repeat(30) });
  });

  it("ne trouve rien sans tag, ni dans un tag tronqué", async () => {
    expect(await lireTags(new Blob(["RIFF....WAVE"]))).toEqual({});
    expect(await lireTags(tag(3, [["TIT2", 0, ascii("Titre")]]).slice(0, 18))).toEqual({});
  });
});
