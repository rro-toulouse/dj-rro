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
import { preparerImport, preparerRegeneration, type OutilsImport } from "../../src/import/importer-stems";
import { VerificationImport } from "../../src/import/verification";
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

/** La préparation suivie de l'ajout, sans rien corriger. */
async function importerStems(trois: File[], avec: OutilsImport) {
  const pret = await preparerImport(trois, avec);
  return pret.ajouter(pret.titre, pret.artiste);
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
        analyser: async (bpm) => {
          g.analyser(bpm);
          return { bpm: g.bpm, tempoInstable: g.tempoInstable, charts: g.charts() };
        },
        changerBpm: async (bpm) => {
          g.changerBpm(bpm);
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

describe("la vérification avant l'ajout (#12)", () => {
  const lire = async (entree: { empreinte: string }, nom: string) =>
    JSON.parse(await (await outils.bibliotheque.fichiers(entree.empreinte)).get(nom)!.text());

  it("écrit le titre, l'artiste et le BPM corrigés dans mix.json et les Charts", async () => {
    const v = new VerificationImport(await preparerImport(fichiers(), outils), () => () => {});
    expect(v.vue()).toMatchObject({ titre: "Titre", artiste: "", bpm: expect.closeTo(120, 0), tempoInstable: false, tempoIntrouvable: false });

    v.saisirTitre("Nouveau");
    v.saisirArtiste("Artiste");
    await v.changerBpm(240);
    expect(v.vue().bpm).toBe(240);
    const { entree } = await v.ajouter();

    expect(await lire(entree, "mix.json")).toMatchObject({ title: "Nouveau", artist: "Artiste" });
    for (const d of ["beginner", "expert"]) {
      expect((await lire(entree, `chart_${d}.json`)).markers[0].beat_us).toBe(250_000);
    }
    expect(atelierFerme).toBe(true);
  });

  it("préremplit depuis les tags ID3 plutôt que depuis le nom", async () => {
    outils.tags = async (f) => (f.name.endsWith("other.wav") ? { titre: "Du tag", artiste: "Elle" } : {});
    outils.decoder = async () => ({ gauche: son(30 * SR), droite: son(30 * SR) });
    expect(await preparerImport(fichiers(), outils)).toMatchObject({ titre: "Du tag", artiste: "Elle" });
  });

  it("annuler ne laisse rien et ferme l'atelier", async () => {
    const v = new VerificationImport(await preparerImport(fichiers(), outils), () => () => {});
    v.annuler();
    expect(atelierFerme).toBe(true);
    await rienNeReste();
  });

  it("un BPM refusé garde l'ancien et se dit", async () => {
    const v = new VerificationImport(await preparerImport(fichiers(), outils), () => () => {});
    await expect(v.changerBpm(5)).rejects.toThrow(/BPM/);
    expect(v.vue()).toMatchObject({ bpm: expect.closeTo(120, 0), occupe: false });
  });

  it("sans tempo détecté, propose 120 BPM et le signale", async () => {
    outils.decoder = async () => ({ gauche: new Float32Array(30 * SR), droite: new Float32Array(30 * SR) });
    const pret = await preparerImport(fichiers(), outils);
    expect(pret).toMatchObject({ bpm: 120, tempoIntrouvable: true });
  });
});

describe("la régénération des Charts d'un Mix importé (#13)", () => {
  const beat = async (empreinte: string) =>
    JSON.parse(await (await outils.bibliotheque.fichiers(empreinte)).get("chart_expert.json")!.text()).markers[0].beat_us;

  async function importe() {
    const { entree } = await importerStems(fichiers(), outils);
    outils.decoder = async () => ({ gauche: son(30 * SR), droite: son(30 * SR) });
    return entree;
  }

  it("part du BPM du Mix, et le remplace par le nouveau sans toucher aux Stems", async () => {
    const entree = await importe();
    const avant = await outils.bibliotheque.fichiers(entree.empreinte);
    const v = new VerificationImport(await preparerRegeneration(entree.empreinte, outils), () => () => {});
    await v.changerBpm(240);
    const nouvelle = (await v.ajouter()).entree;

    expect(await beat(nouvelle.empreinte)).toBe(250_000);
    expect(nouvelle.titre).toBe("Titre");
    const apres = await outils.bibliotheque.fichiers(nouvelle.empreinte);
    for (const stem of ["green.opus", "blue.opus", "red.opus"]) {
      expect(new Uint8Array(await apres.get(stem)!.arrayBuffer())).toEqual(new Uint8Array(await avant.get(stem)!.arrayBuffer()));
    }

    // Une seconde régénération propose le BPM choisi, pas le détecté.
    const encore = await preparerRegeneration(nouvelle.empreinte, outils);
    expect(encore).toMatchObject({ bpm: expect.closeTo(240, 0), remplacement: true });
    encore.annuler();
  });
});
