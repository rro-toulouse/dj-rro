// Le modèle de Séparation (#14) : téléchargé au premier Import, vérifié par SHA-256, gardé en cache.

import { describe, expect, it, vi } from "vitest";
import { chargerModele, enPrecision, MODELE, type ManifesteModele } from "../../src/separation/modele";
import { Disque } from "../bibliotheque/opfs-memoire";

async function sha(texte: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte)));
  return Array.from(h, (o) => o.toString(16).padStart(2, "0")).join("");
}

const BASE = "https://contenu/modeles/";
const manifeste = async (): Promise<ManifesteModele> => ({
  fichiers: [
    { nom: "a.onnx", taille: 3, sha256: await sha("abc") },
    { nom: "b.wasm", taille: 2, sha256: await sha("de") },
  ],
});
const serveur = (contenus: Record<string, string>) => vi.fn(async (url: string) => {
  const c = contenus[url.slice(BASE.length)];
  return new Response(c ?? "", { status: c === undefined ? 404 : 200 });
});
const texte = (b: ArrayBuffer) => new TextDecoder().decode(b);

describe("enPrecision", () => {
  it.each(["fp16", "fp32"] as const)("en %s, garde quatre modèles de cette précision et le WASM", (precision) => {
    const { fichiers } = enPrecision(MODELE, precision);
    expect(fichiers.filter((f) => f.precision === precision).map((f) => f.nom.split(".")[0])).toEqual(["vocals", "drums", "bass", "other"]);
    expect(fichiers.filter((f) => f.precision !== precision).map((f) => f.nom)).toEqual(["ort-wasm-simd-threaded.asyncify.wasm"]);
  });
});

describe("chargerModele", () => {
  it("télécharge sous <sha256>/<nom>, puis relit le cache", async () => {
    const m = await manifeste();
    const disque = new Disque();
    const f = serveur({ [`${m.fichiers[0].sha256}/a.onnx`]: "abc", [`${m.fichiers[1].sha256}/b.wasm`]: "de" });
    const progres: number[] = [];

    const premier = await chargerModele(m, BASE, { opfs: disque.opfs, fetch: f }, (recus) => progres.push(recus));
    const second = await chargerModele(m, BASE, { opfs: disque.opfs, fetch: f });

    expect(texte(premier.get("a.onnx")!)).toBe("abc");
    expect(texte(second.get("b.wasm")!)).toBe("de");
    expect(f).toHaveBeenCalledTimes(2);
    expect(progres.at(-1)).toBe(5);
  });

  it("refuse un fichier corrompu et ne le garde pas", async () => {
    const m = await manifeste();
    const disque = new Disque();
    const faux = serveur({ [`${m.fichiers[0].sha256}/a.onnx`]: "abX" });

    await expect(chargerModele(m, BASE, { opfs: disque.opfs, fetch: faux })).rejects.toMatchObject({ cle: "erreurs.separation.modeleCorrompu" });

    const bon = serveur({ [`${m.fichiers[0].sha256}/a.onnx`]: "abc", [`${m.fichiers[1].sha256}/b.wasm`]: "de" });
    await chargerModele(m, BASE, { opfs: disque.opfs, fetch: bon });
    expect(bon).toHaveBeenCalledTimes(2);
  });

  it("dit que le modèle est indisponible", async () => {
    const disque = new Disque();
    await expect(chargerModele(await manifeste(), BASE, { opfs: disque.opfs, fetch: serveur({}) })).rejects.toMatchObject({
      cle: "erreurs.separation.modeleIndisponible",
    });
  });
});
