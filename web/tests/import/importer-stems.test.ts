// L'Import de trois Stems séparés (#11), de leurs fichiers au Mix de la Bibliothèque. Le décodage et
// l'encodage Opus sont ceux du navigateur (e2e/import-stems.e2e.ts) : ici, ils sont factices. Les
// Charts, la validation et la Bibliothèque sont les vrais, sur un OPFS en mémoire.

import { readFileSync } from "node:fs";
import { IDBFactory } from "fake-indexeddb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Bibliotheque, ErreurQuota } from "../../src/bibliotheque/bibliotheque";
import { validerMix } from "../../src/bibliotheque/validation";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { GenerateurCharts } from "../../src/import/generateur-charts";
import { importerStems, type OutilsImport } from "../../src/import/importer-stems";
import { EcrivainOggOpus, FRAMES_PAR_PAQUET } from "../../src/import/ogg-opus";
import { Stockage } from "../../src/sauvegarde/stockage";
import { Disque } from "../bibliotheque/opfs-memoire";

beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

const WASM = new URL("../../../target/wasm32-unknown-unknown/release/rro_page.wasm", import.meta.url);
const module = new WebAssembly.Module(readFileSync(WASM));
const SR = 48_000;

/** Un coup grave par temps à 120 BPM. */
function son(frames: number): Float32Array<ArrayBuffer> {
  const pcm = new Float32Array(frames);
  for (let debut = SR / 10; debut < frames; debut += SR / 2) {
    for (let i = 0; i < SR / 8 && debut + i < frames; i++) {
      pcm[debut + i] = 0.6 * Math.exp(-i / 2000) * Math.sin((2 * Math.PI * 60 * i) / SR);
    }
  }
  return pcm;
}

/** Un fichier factice : son texte est sa durée en frames. */
const fichier = (nom: string, frames: number) => new File([String(frames)], nom);
const fichiers = (frames = 30 * SR) => [fichier("Titre_vocals.wav", frames), fichier("Titre_other.wav", frames), fichier("Titre_drums.wav", frames)];

/** Un fichier Opus de `frames` frames, aux paquets factices. */
function opus(frames: number): Blob {
  const ogg = new EcrivainOggOpus(312);
  for (let n = 0; n < frames + 312; n += FRAMES_PAR_PAQUET) {
    ogg.ajouter(new Uint8Array([0xfc]));
  }
  return ogg.finir(frames);
}

let disque: Disque;
let stockage: Stockage;
let atelierFerme: boolean;
let outils: OutilsImport;

beforeEach(async () => {
  disque = new Disque();
  stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
  atelierFerme = false;
  const bibliotheque = new Bibliotheque({ opfs: disque.opfs, stockage, valider: (f) => validerMix(module, f), navigateur: disque.stockage() });
  outils = {
    bibliotheque,
    decoder: async (f) => {
      const frames = Number(await f.text());
      if (Number.isNaN(frames)) throw new DOMException("bad data", "EncodingError");
      return { gauche: son(frames), droite: son(frames) };
    },
    encoder: async (gauche) => opus(gauche.length),
    ouvrirAtelier: async () => {
      const g = GenerateurCharts.creer(module);
      return {
        ajouterStem: async (lane, gauche, droite) => g.ajouterStem(lane, gauche, droite),
        analyser: async () => {
          g.analyser();
          return { bpm: g.bpm, tempoInstable: g.tempoInstable, charts: g.charts() };
        },
        fermer: () => {
          atelierFerme = true;
        },
      };
    },
  };
});

async function rienNeReste(): Promise<void> {
  expect(await stockage.mixes()).toEqual([]);
  for (const nom of ["import", "mixes"]) {
    const dossier = await disque.opfs.getDirectoryHandle(nom, { create: true });
    for await (const entree of dossier.values()) {
      expect.fail(`reste dans ${nom}/ : ${entree.name}`);
    }
  }
}

describe("importerStems", () => {
  it("installe un Mix de cinq Difficultés, titré d'après les fichiers", async () => {
    const { entree } = await importerStems(fichiers(), outils);

    expect(entree.titre).toBe("Titre");
    expect(entree.charts.map((c) => c.difficulte)).toEqual(["beginner", "easy", "medium", "hard", "expert"]);
    const installes = await outils.bibliotheque.fichiers(entree.empreinte);
    expect([...installes.keys()].sort()).toContain("green.opus");
    expect(atelierFerme).toBe(true);
  });

  it("complète par du silence un écart de 100 ms", async () => {
    const trois = fichiers(31 * SR);
    trois[1] = fichier("other.wav", 31 * SR - SR / 10);
    const { entree } = await importerStems(trois, outils);
    expect((await outils.bibliotheque.fichiers(entree.empreinte)).get("blue.opus")!.size).toBe(opus(31 * SR).size);
  });

  it("juge la durée minimale sur le Mix, une fois les Stems complétés", async () => {
    const trois = fichiers();
    trois[0] = fichier("vocals.wav", 30 * SR - SR / 10);
    await expect(importerStems(trois, outils)).resolves.toBeDefined();
  });

  it.each([
    ["un écart de plus de 100 ms", [31 * SR, 31 * SR - SR / 10 - 1, 31 * SR], /durées/],
    ["moins de 30 s", [30 * SR - 1, 30 * SR - 1, 30 * SR - 1], /30 s/],
    ["plus de 10 min", [600 * SR + 1, 600 * SR + 1, 600 * SR + 1], /10 min/],
    ["un fichier illisible", [30 * SR, Number.NaN, 30 * SR], /other\.wav/],
  ])("refuse %s avant tout calcul, sans rien laisser", async (_, durees, message) => {
    let ouvert = false;
    const ouvrir = outils.ouvrirAtelier;
    outils.ouvrirAtelier = () => ((ouvert = true), ouvrir());
    const trois = ["vocals.wav", "other.wav", "drums.wav"].map((n, i) => fichier(n, durees[i]));

    await expect(importerStems(trois, outils)).rejects.toThrow(message);

    expect(ouvert).toBe(false);
    await rienNeReste();
  });

  it("ferme l'atelier et ne laisse rien quand l'encodage échoue", async () => {
    outils.encoder = async () => Promise.reject(new Error("encodage"));
    await expect(importerStems(fichiers(), outils)).rejects.toThrow("encodage");
    expect(atelierFerme).toBe(true);
    await rienNeReste();
  });

  it("quota dépassé : ErreurQuota, et rien ne reste", async () => {
    disque.quota = 1000;
    await expect(importerStems(fichiers(), outils)).rejects.toThrow(ErreurQuota);
    await rienNeReste();
  });
});
