// La préparation d'un Mix à partir de trois Stems décodés (ceux de la Séparation) et la régénération
// des Charts. Le décodage et l'encodage Opus sont ceux du navigateur (e2e/separation.e2e.ts) : ici,
// ils sont factices. Les
// Charts, la validation et la Bibliothèque sont les vrais, sur un OPFS en mémoire.

import { readFileSync } from "node:fs";
import { IDBFactory } from "fake-indexeddb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Bibliotheque, ErreurQuota } from "../../src/bibliotheque/bibliotheque";
import { validerMix } from "../../src/bibliotheque/validation";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { GenerateurCharts } from "../../src/import/generateur-charts";
import { preparerLanes, preparerRegeneration, type OutilsImport } from "../../src/import/importer-stems";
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

/** Un fichier Opus de `frames` frames, aux paquets factices. */
function opus(frames: number): Blob {
  const ogg = new EcrivainOggOpus(312);
  for (let n = 0; n < frames + 312; n += FRAMES_PAR_PAQUET) {
    ogg.ajouter(new Uint8Array([0xfc]));
  }
  return ogg.finir(frames);
}

/** Les trois Stems décodés d'un Mix, dans l'ordre des Lanes. */
const stems = (frames = 30 * SR, silence = false) =>
  [0, 1, 2].map(() => {
    const pcm = silence ? new Float32Array(frames) : son(frames);
    return { gauche: pcm, droite: pcm.slice() };
  });
const preparer = (avec: OutilsImport, trois = stems()) => preparerLanes(trois, "Titre", "", avec);

/** La préparation suivie de l'ajout, sans rien corriger. */
async function ajouter(avec: OutilsImport) {
  const pret = await preparer(avec);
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
    decoder: async () => ({ gauche: son(30 * SR), droite: son(30 * SR) }),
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

describe("preparerLanes", () => {
  it("installe un Mix de cinq Difficultés", async () => {
    const { entree } = await ajouter(outils);

    expect(entree.titre).toBe("Titre");
    expect(entree.charts.map((c) => c.difficulte)).toEqual(["beginner", "easy", "medium", "hard", "expert"]);
    const installes = await outils.bibliotheque.fichiers(entree.empreinte);
    expect([...installes.keys()].sort()).toContain("green.opus");
    expect(atelierFerme).toBe(true);
  });

  it("ferme l'atelier et ne laisse rien quand l'encodage échoue", async () => {
    outils.encoder = async () => Promise.reject(new Error("encodage"));
    await expect(ajouter(outils)).rejects.toThrow("encodage");
    expect(atelierFerme).toBe(true);
    await rienNeReste();
  });

  it("quota dépassé : ErreurQuota, et rien ne reste", async () => {
    disque.quota = 1000;
    await expect(ajouter(outils)).rejects.toThrow(ErreurQuota);
    await rienNeReste();
  });
});

describe("la vérification avant l'ajout (#12)", () => {
  const lire = async (entree: { empreinte: string }, nom: string) =>
    JSON.parse(await (await outils.bibliotheque.fichiers(entree.empreinte)).get(nom)!.text());

  it("écrit le titre, l'artiste et le BPM corrigés dans mix.json et les Charts", async () => {
    const v = new VerificationImport(await preparer(outils), () => () => {});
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

  it("annuler ne laisse rien et ferme l'atelier", async () => {
    const v = new VerificationImport(await preparer(outils), () => () => {});
    v.annuler();
    expect(atelierFerme).toBe(true);
    await rienNeReste();
  });

  it("un BPM refusé garde l'ancien et se dit", async () => {
    const v = new VerificationImport(await preparer(outils), () => () => {});
    await expect(v.changerBpm(5)).rejects.toThrow(/BPM/);
    expect(v.vue()).toMatchObject({ bpm: expect.closeTo(120, 0), occupe: false });
  });

  it("sans tempo détecté, propose 120 BPM et le signale", async () => {
    const pret = await preparer(outils, stems(30 * SR, true));
    expect(pret).toMatchObject({ bpm: 120, tempoIntrouvable: true });
  });
});

describe("la régénération des Charts d'un Mix importé (#13)", () => {
  const beat = async (empreinte: string) =>
    JSON.parse(await (await outils.bibliotheque.fichiers(empreinte)).get("chart_expert.json")!.text()).markers[0].beat_us;

  async function importe() {
    return (await ajouter(outils)).entree;
  }

  it("garde le titre et l'artiste de la Bibliothèque, même s'ils diffèrent de mix.json", async () => {
    const entree = await importe();
    const pret = await preparerRegeneration(entree.empreinte, outils, { titre: "Renommé", artiste: "Moi" });

    expect(pret).toMatchObject({ titre: "Renommé", artiste: "Moi" });
    pret.annuler();
  });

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
