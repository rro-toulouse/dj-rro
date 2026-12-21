// Le conteneur Ogg d'un Stem encodé par le jeu (#10, RFC 3533 et 7845), sur des paquets factices :
// ses pages sont relues ici, et rro_page.wasm accepte un Mix fait de trois de ces fichiers.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validerMix } from "../../src/bibliotheque/validation";
import { EcrivainOggOpus, FRAMES_PAR_PAQUET } from "../../src/import/ogg-opus";

const PRE_SKIP = 312;
const BOS = 2;
const EOS = 4;

interface Page {
  drapeaux: number;
  granule: number;
  serial: number;
  numero: number;
  segments: number[];
  contenu: Uint8Array;
}

/** Le CRC d'Ogg (polynôme 0x04c11db7, sans réflexion), bit à bit : indépendant de la table du code. */
function crc(octets: Uint8Array): number {
  let c = 0;
  for (const o of octets) {
    c ^= o << 24;
    for (let i = 0; i < 8; i++) {
      c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
    }
  }
  return c >>> 0;
}

function lirePages(octets: Uint8Array): Page[] {
  const pages: Page[] = [];
  for (let i = 0; i < octets.length; ) {
    const v = new DataView(octets.buffer, octets.byteOffset + i);
    expect(String.fromCharCode(...octets.subarray(i, i + 4))).toBe("OggS");
    const n = v.getUint8(26);
    const segments = [...octets.subarray(i + 27, i + 27 + n)];
    const debut = i + 27 + n;
    const fin = debut + segments.reduce((a, b) => a + b, 0);
    const sansCrc = octets.slice(i, fin);
    sansCrc.fill(0, 22, 26);
    expect(v.getUint32(22, true)).toBe(crc(sansCrc));
    pages.push({
      drapeaux: v.getUint8(5),
      granule: Number(v.getBigInt64(6, true)),
      serial: v.getUint32(14, true),
      numero: v.getUint32(18, true),
      segments,
      contenu: octets.slice(debut, fin),
    });
    i = fin;
  }
  return pages;
}

/** Les paquets des pages, réunis d'après leurs segments. */
function paquets(pages: Page[]): Uint8Array[] {
  const sortie: Uint8Array[] = [];
  let courant: number[] = [];
  for (const p of pages) {
    let i = 0;
    for (const s of p.segments) {
      courant.push(...p.contenu.subarray(i, i + s));
      i += s;
      if (s < 255) {
        sortie.push(new Uint8Array(courant));
        courant = [];
      }
    }
  }
  expect(courant).toEqual([]);
  return sortie;
}

/** Un paquet factice de `taille` octets, reconnaissable à son numéro. */
const paquet = (n: number, taille: number) => new Uint8Array(taille).map((_, i) => (n * 31 + i) & 0xff);

/** Le fichier d'un audio de `frames`, avec `enTrop` paquets après sa fin. */
async function fichier(frames: number, tailles = (n: number) => 300 + (n % 50), enTrop = 0): Promise<Uint8Array<ArrayBuffer>> {
  const ecrivain = new EcrivainOggOpus(PRE_SKIP);
  const n = Math.ceil((PRE_SKIP + frames) / FRAMES_PAR_PAQUET) + enTrop;
  for (let i = 0; i < n; i++) {
    ecrivain.ajouter(paquet(i, tailles(i)));
  }
  return new Uint8Array(await ecrivain.finir(frames).arrayBuffer());
}

describe("EcrivainOggOpus", () => {
  it("ouvre le flux par OpusHead, puis OpusTags, chacun dans sa page", async () => {
    const pages = lirePages(await fichier(48_000));
    const [tete, tags] = pages;

    expect(tete.drapeaux).toBe(BOS);
    expect(tete.granule).toBe(0);
    const v = new DataView(tete.contenu.buffer);
    expect(tete.contenu.length).toBe(19);
    expect(String.fromCharCode(...tete.contenu.subarray(0, 8))).toBe("OpusHead");
    expect([v.getUint8(8), v.getUint8(9), v.getUint16(10, true)]).toEqual([1, 2, PRE_SKIP]);
    expect([v.getUint32(12, true), v.getInt16(16, true), v.getUint8(18)]).toEqual([48_000, 0, 0]);
    expect(String.fromCharCode(...tags.contenu.subarray(0, 8))).toBe("OpusTags");
    expect(tags.granule).toBe(0);
  });

  it("numérote les pages d'un seul flux, et ne ferme que la dernière", async () => {
    const pages = lirePages(await fichier(10 * 48_000));
    expect(pages.map((p) => p.numero)).toEqual(pages.map((_, i) => i));
    expect(new Set(pages.map((p) => p.serial)).size).toBe(1);
    expect(pages.map((p) => p.drapeaux)).toEqual(pages.map((_, i) => (i === 0 ? BOS : i === pages.length - 1 ? EOS : 0)));
  });

  it("rend les paquets intacts, y compris de taille multiple de 255", async () => {
    const tailles = (n: number) => [1, 254, 255, 256, 510, 1275][n % 6];
    const lus = paquets(lirePages(await fichier(5 * 48_000, tailles))).slice(2);
    expect(lus.length).toBe(Math.ceil((PRE_SKIP + 5 * 48_000) / FRAMES_PAR_PAQUET));
    lus.forEach((p, i) => expect(p, `paquet ${i}`).toEqual(paquet(i, tailles(i))));
  });

  // Fin au milieu d'un paquet, à sa dernière frame, à la première du suivant ; une seule frame.
  it.each([48_000, 50 * 960 - PRE_SKIP, 50 * 960 - PRE_SKIP + 1, 1])("%i frames : le granule final est exact", async (frames) => {
    const pages = lirePages(await fichier(frames));
    const audio = pages.slice(2);
    expect(audio.at(-1)!.granule).toBe(PRE_SKIP + frames);
    // Avant la dernière, une page compte les frames de ses paquets entiers.
    let finis = 0;
    for (const p of audio.slice(0, -1)) {
      finis += p.segments.filter((s) => s < 255).length;
      expect(p.granule).toBe(finis * FRAMES_PAR_PAQUET);
    }
  });

  it("écarte les paquets qui commencent après la fin", async () => {
    expect(await fichier(48_000, undefined, 7)).toEqual(await fichier(48_000));
  });

  it("donne les mêmes octets pour le même audio : l'Empreinte du Mix ne dépend que de lui", async () => {
    expect(await fichier(96_000)).toEqual(await fichier(96_000));
  });

  it("refuse une fin que les paquets n'atteignent pas", () => {
    const ecrivain = new EcrivainOggOpus(PRE_SKIP);
    ecrivain.ajouter(paquet(0, 300));
    expect(() => ecrivain.finir(FRAMES_PAR_PAQUET)).toThrow(/packets/);
  });
});

describe("validation par rro_page.wasm", () => {
  const module = new WebAssembly.Module(readFileSync(new URL("../../../target/wasm32-unknown-unknown/release/rro_page.wasm", import.meta.url)));
  const chart = JSON.stringify({ format: 1, markers: [], notes: [], zones: [] });

  it.each([48_000, 123_457])("accepte trois Stems de %i frames, à la frame près", async (frames) => {
    const stem = new Blob([await fichier(frames)]);
    const mix = new Map([
      ["mix.json", new Blob([JSON.stringify({ format: 1, title: "t", artist: "a" })])],
      ...["green", "blue", "red"].map((l) => [`${l}.opus`, stem] as [string, Blob]),
      ["chart_easy.json", new Blob([chart])],
    ]);
    expect((await validerMix(module, mix)).frames).toBe(frames);
  });
});
