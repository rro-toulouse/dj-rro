// L'import d'un Mix natif dans l'OPFS (PRD M16, ticket 2) : écriture dans import/<uuid>/, validation,
// Empreinte, déplacement vers mixes/<empreinte>/, puis entrée IndexedDB ; nettoyage au démarrage,
// doublons, persist() et quota ; suppression d'un Mix (ticket 5). L'OPFS est en mémoire, IndexedDB vient de fake-indexeddb, la
// validation du vrai rro_page.wasm.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { IDBFactory } from "fake-indexeddb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Bibliotheque, ErreurQuota, type Etape } from "../../src/bibliotheque/bibliotheque";
import { calculerEmpreintes } from "../../src/bibliotheque/empreintes";
import { validerMix } from "../../src/bibliotheque/validation";
import { Stockage } from "../../src/sauvegarde/stockage";
import { Disque } from "./opfs-memoire";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";

// Les erreurs affichées se lisent en français (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

const WASM = new URL("../../../target/wasm32-unknown-unknown/release/rro_page.wasm", import.meta.url);
const module = new WebAssembly.Module(readFileSync(WASM));
const MIXES = fileURLToPath(new URL("../../../engine/tests/golden/mixes/", import.meta.url));

function golden(nom: string, prefixe = ""): Map<string, Blob> {
  const dossier = join(MIXES, nom);
  return new Map(
    readdirSync(dossier, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => {
        const chemin = join(f.parentPath, f.name);
        return [prefixe + relative(dossier, chemin).split(sep).join("/"), new Blob([readFileSync(chemin)])];
      }),
  );
}

const avecMeta = (fichiers: Map<string, Blob>, titre: string, artiste = "Artiste") =>
  new Map(fichiers).set("mix.json", new Blob([JSON.stringify({ format: 1, title: titre, artist: artiste })]));

let disque: Disque;
let stockage: Stockage;
let navigateur: ReturnType<Disque["stockage"]>;
let fautes: Partial<Record<Etape, () => void>>;

function bibliotheque(): Bibliotheque {
  let n = 0;
  return new Bibliotheque({
    opfs: disque.opfs,
    stockage,
    valider: (f) => validerMix(module, f),
    navigateur,
    uuid: () => `import-${++n}`,
    maintenant: () => 1_700_000_000_000 + n,
    apres: async (etape) => fautes[etape]?.(),
  });
}

beforeEach(async () => {
  disque = new Disque();
  stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
  navigateur = disque.stockage();
  fautes = {};
});

describe("importer", () => {
  it("copie le Mix dans mixes/<empreinte>/ et ajoute son entrée", async () => {
    const source = golden("judge/taps");
    const { empreinte, charts } = await calculerEmpreintes(source);

    const resultat = await bibliotheque().importer(source);

    expect(resultat.doublon).toBe(false);
    expect(resultat.entree).toEqual({
      empreinte,
      titre: expect.any(String),
      artiste: expect.any(String),
      charts: [
        { difficulte: "easy", empreinteChart: charts.easy },
        { difficulte: "expert", empreinteChart: charts.expert },
      ],
      importeLe: expect.any(Number),
    });
    expect(await stockage.mix(empreinte)).toEqual(resultat.entree);
    expect(disque.racine.chemins()).toEqual(
      ["blue.flac", "chart_easy.json", "chart_expert.json", "green.flac", "mix.json", "red.flac"].map((c) => `mixes/${empreinte}/${c}`),
    );
  });

  it("garde les samples et ignore les fichiers inconnus, depuis l'unique dossier du Mix", async () => {
    const source = golden("fx", "fx/").set("fx/lisez-moi.txt", new Blob(["x"]));
    const { entree } = await bibliotheque().importer(source);
    const fichiers = await bibliotheque().fichiers(entree.empreinte);
    expect([...fichiers.keys()].sort()).toEqual([...golden("fx").keys()].sort());
    expect(await fichiers.get("samples/01.wav")!.arrayBuffer()).toEqual(await golden("fx").get("samples/01.wav")!.arrayBuffer());
  });

  it("refuse un Mix invalide avec son message et ne laisse rien", async () => {
    await expect(bibliotheque().importer(golden("invalides/stem-44k1"))).rejects.toThrow(/blue\.flac.*44\s100/);
    expect(disque.racine.chemins()).toEqual([]);
    expect(await stockage.mixes()).toEqual([]);
  });

  it("refuse une source sans mix.json sans rien écrire", async () => {
    await expect(bibliotheque().importer(new Map([["green.flac", new Blob(["x"])]]))).rejects.toThrow(/mix\.json/);
    expect(disque.racine.chemins()).toEqual([]);
  });

  it("même Empreinte : rien n'est copié, le titre et l'artiste sont remplacés", async () => {
    const premier = await bibliotheque().importer(avecMeta(golden("judge/taps"), "Ancien", "A"));
    const avant = disque.racine.chemins();

    const second = await bibliotheque().importer(avecMeta(golden("judge/taps"), "Nouveau", "B"));

    expect(second.doublon).toBe(true);
    expect(second.entree).toEqual({ ...premier.entree, titre: "Nouveau", artiste: "B" });
    expect(await stockage.mixes()).toEqual([second.entree]);
    expect(disque.racine.chemins()).toEqual(avant);
  });

  it("garde la licence de mix.json dans l'entrée, et la remplace sur un doublon", async () => {
    const licence = (auteur: string) => ({ spdx: "CC-BY-4.0", auteur, source: "https://exemple.org" });
    const avecLicence = (auteur: string) =>
      new Map(golden("judge/taps")).set("mix.json", new Blob([JSON.stringify({ format: 1, title: "T", artist: "A", licence: licence(auteur) })]));

    const premier = await bibliotheque().importer(avecLicence("Ancienne"));
    expect(premier.entree.licence).toEqual(licence("Ancienne"));

    const second = await bibliotheque().importer(avecLicence("Nouvelle"));
    expect(second.entree).toEqual({ ...premier.entree, licence: licence("Nouvelle") });
    expect(await stockage.mixes()).toEqual([second.entree]);

    const sans = await bibliotheque().importer(avecMeta(golden("judge/taps"), "T", "A"));
    expect(sans.entree.licence).toBeUndefined();
  });

  it("même titre, Empreinte différente : les deux Mix restent", async () => {
    await bibliotheque().importer(avecMeta(golden("judge/taps"), "Même"));
    await bibliotheque().importer(avecMeta(golden("judge/tenue"), "Même"));
    expect((await stockage.mixes()).map((m) => m.titre)).toEqual(["Même", "Même"]);
  });

  it("demande persist() au premier import seulement", async () => {
    const premier = await bibliotheque().importer(golden("judge/taps"));
    await bibliotheque().importer(golden("judge/tenue"));
    expect(premier.persistant).toBe(true);
    expect(navigateur.etat.demandes).toBe(1);
  });

  it("dit quand persist() est refusé", async () => {
    navigateur.persist = async () => false;
    expect((await bibliotheque().importer(golden("judge/taps"))).persistant).toBe(false);
  });

  it("annule l'import sur QuotaExceededError, avec l'espace nécessaire et l'espace libre", async () => {
    disque.quota = 100_000;
    const source = golden("judge/taps");
    const taille = [...source.values()].reduce((n, b) => n + b.size, 0);

    const erreur = await bibliotheque()
      .importer(source)
      .then(
        () => expect.unreachable(),
        (e: unknown) => e,
      );

    expect(erreur).toBeInstanceOf(ErreurQuota);
    expect(erreur).toMatchObject({ necessaire: taille, libre: 100_000 });
    expect((erreur as Error).message).toMatch(/Mo/);
    expect(disque.racine.chemins()).toEqual([]);
    expect(await stockage.mixes()).toEqual([]);
  });

  it("charge les fichiers d'un Mix importé, par chemin relatif", async () => {
    const source = golden("judge/taps");
    const { entree } = await bibliotheque().importer(source);
    const fichiers = await bibliotheque().fichiers(entree.empreinte);
    expect(await fichiers.get("chart_expert.json")!.text()).toBe(await source.get("chart_expert.json")!.text());
  });
});

describe("supprimer", () => {
  it("efface les fichiers et l'entrée du Mix, et garde ses scores, qui reviennent au réimport", async () => {
    const garde = await bibliotheque().importer(golden("judge/tenue"));
    const { entree } = await bibliotheque().importer(golden("judge/taps"));
    const expert = entree.charts.find((c) => c.difficulte === "expert")!.empreinteChart;
    await stockage.ajouterScore({ partie: "p1", empreinteChart: expert, score: 4200, finieLe: 1 });

    await bibliotheque().supprimer(entree.empreinte);

    expect(await stockage.mixes()).toEqual([garde.entree]);
    expect(disque.racine.chemins().every((c) => c.startsWith(`mixes/${garde.entree.empreinte}/`))).toBe(true);
    expect(await stockage.scores(expert)).toHaveLength(1);

    const reimport = await bibliotheque().importer(golden("judge/taps"));
    expect(reimport.doublon).toBe(false);
    expect(reimport.entree.charts).toEqual(entree.charts);
    expect((await stockage.meilleurScore(expert))?.score).toBe(4200);
  });

  it("ne fait rien pour un Mix absent", async () => {
    await bibliotheque().supprimer("absent");
    expect(await stockage.mixes()).toEqual([]);
  });
});

describe("nettoyer", () => {
  for (const etape of ["ecrit", "valide", "deplace"] as const) {
    it(`après un import interrompu (${etape}), ne laisse ni dossier orphelin ni entrée sans fichiers`, async () => {
      await bibliotheque().importer(golden("judge/tenue"));
      fautes[etape] = () => {
        throw new Error("onglet fermé");
      };
      await expect(bibliotheque().importer(golden("judge/taps"))).rejects.toThrow("onglet fermé");

      const disparus = await bibliotheque().nettoyer();

      const entrees = await stockage.mixes();
      expect(disparus).toEqual([]);
      expect(entrees).toHaveLength(1);
      expect(disque.racine.chemins().every((c) => c.startsWith(`mixes/${entrees[0].empreinte}/`))).toBe(true);
    });
  }

  it("supprime import/, les dossiers sans entrée et les entrées sans dossier, et renvoie ces dernières", async () => {
    const { entree } = await bibliotheque().importer(avecMeta(golden("judge/taps"), "Disparu"));
    const garde = await bibliotheque().importer(golden("judge/tenue"));
    const mixes = await disque.racine.getDirectoryHandle("mixes");
    await mixes.removeEntry(entree.empreinte, { recursive: true });
    await (await mixes.getDirectoryHandle("orphelin", { create: true })).getFileHandle("green.flac", { create: true });
    await (await (await disque.racine.getDirectoryHandle("import", { create: true })).getDirectoryHandle("x", { create: true })).getFileHandle("mix.json", { create: true });

    const disparus = await bibliotheque().nettoyer();

    expect(disparus).toEqual([entree]);
    expect(await stockage.mixes()).toEqual([garde.entree]);
    expect(disque.racine.chemins().every((c) => c.startsWith(`mixes/${garde.entree.empreinte}/`))).toBe(true);
    expect([...disque.racine.enfants.keys()]).toEqual(["mixes"]);
  });

  it("ne fait rien sur un OPFS vierge", async () => {
    expect(await bibliotheque().nettoyer()).toEqual([]);
  });
});
