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
import { dureeDuStem } from "../../src/bibliotheque/duree";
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

describe("examiner, avant l'ajout d'un mix.json", () => {
  it("propose le titre et l'artiste de mix.json, sans rien écrire", async () => {
    const examen = await bibliotheque().examiner(avecMeta(golden("judge/taps"), "Titre lu"), "dossier");

    expect(examen).toEqual({ titre: "Titre lu", artiste: "Artiste", deja: false });
    expect(await stockage.mixes()).toEqual([]);
    expect(disque.racine.chemins()).toEqual([]);
  });

  it("propose le nom du dossier quand mix.json n'a pas de titre", async () => {
    const examen = await bibliotheque().examiner(avecMeta(golden("judge/taps"), "", ""), "Mon dossier");

    expect(examen).toEqual({ titre: "Mon dossier", artiste: "", deja: false });
  });

  it("propose les noms de la Bibliothèque pour un Mix déjà là", async () => {
    const b = bibliotheque();
    await b.importer(golden("judge/taps"), { noms: { titre: "Renommé", artiste: "Moi" } });

    expect(await b.examiner(golden("judge/taps"), "dossier")).toEqual({ titre: "Renommé", artiste: "Moi", deja: true });
  });

  it("refuse un Mix invalide avant toute saisie", async () => {
    const source = golden("judge/taps");
    source.delete("green.flac");

    await expect(bibliotheque().examiner(source, "dossier")).rejects.toThrow();
  });
});

describe("completerDurees", () => {
  it("lit la durée des Mix importés avant qu'elle soit gardée, une seule fois", async () => {
    const { entree } = await bibliotheque().importer(golden("judge/taps"));
    const { duree, ...ancienne } = entree;
    await stockage.ajouterMix(ancienne);

    expect(await bibliotheque().completerDurees()).toBe(1);

    expect(duree).toBeGreaterThan(0);
    expect(await stockage.mix(entree.empreinte)).toEqual(entree);
    expect(await bibliotheque().completerDurees()).toBe(0);
  });

  it("laisse sans durée un Mix dont les Stems ne se lisent pas", async () => {
    const { entree } = await bibliotheque().importer(golden("judge/taps"));
    const ancienne = { ...entree, duree: undefined };
    await stockage.ajouterMix({ ...ancienne, empreinte: "f".repeat(64) });

    expect(await bibliotheque().completerDurees()).toBe(0);
  });
});

describe("importer", () => {
  it("garde le titre et l'artiste saisis, avec la même Empreinte", async () => {
    const { empreinte } = await calculerEmpreintes(golden("judge/taps"));

    const { entree } = await bibliotheque().importer(golden("judge/taps"), { noms: { titre: "Saisi", artiste: "Elle" } });

    expect(entree).toMatchObject({ empreinte, titre: "Saisi", artiste: "Elle" });
  });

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
      duree: await dureeDuStem(source.get("red.flac")!),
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

describe("remplacer les Charts d'un Mix (#13)", () => {
  /** Le Mix `source`, son Chart easy changé. */
  async function regenere(source: Map<string, Blob>): Promise<Map<string, Blob>> {
    const chart = JSON.parse(await source.get("chart_easy.json")!.text());
    chart.notes = chart.notes.slice(1);
    return new Map(source).set("chart_easy.json", new Blob([JSON.stringify(chart)]));
  }

  async function installe() {
    const source = golden("judge/taps");
    const b = bibliotheque();
    const { entree } = await b.importer(source);
    await stockage.creerPlaylist("P", [entree.empreinte, "autre", entree.empreinte], { id: "p" });
    return { b, source, ancienne: entree };
  }

  const dossiers = async () => {
    const noms: string[] = [];
    for await (const e of (await disque.opfs.getDirectoryHandle("mixes")).values()) noms.push(e.name);
    return noms;
  };

  it("change l'Empreinte, garde les Stems à l'octet près et met à jour les Playlists", async () => {
    const { b, source, ancienne } = await installe();

    const { entree } = await b.remplacer(ancienne.empreinte, await regenere(source));

    expect(entree.empreinte).not.toBe(ancienne.empreinte);
    expect(entree.importeLe).toBe(ancienne.importeLe);
    expect((await stockage.mixes()).map((e) => e.empreinte)).toEqual([entree.empreinte]);
    expect(await dossiers()).toEqual([entree.empreinte]);
    expect((await stockage.playlist("p"))!.mix).toEqual([entree.empreinte, "autre", entree.empreinte]);
    const fichiers = await b.fichiers(entree.empreinte);
    for (const stem of ["green.flac", "blue.flac", "red.flac"]) {
      // `toEqual` compare un Stem élément par élément : plusieurs secondes en CI.
      expect(Buffer.from(await fichiers.get(stem)!.arrayBuffer()).equals(Buffer.from(await source.get(stem)!.arrayBuffer())), stem).toBe(true);
    }
  });

  it("sans changement, garde le Mix", async () => {
    const { b, source, ancienne } = await installe();
    const { entree } = await b.remplacer(ancienne.empreinte, source);
    expect(entree.empreinte).toBe(ancienne.empreinte);
    expect(await dossiers()).toEqual([ancienne.empreinte]);
  });

  it.each(["ecrit", "valide", "deplace", "remplace"] as const)("interrompu après « %s » : l'ancien Mix ou le nouveau, entier", async (etape) => {
    const { b, source, ancienne } = await installe();
    fautes[etape] = () => {
      throw new Error("coupure");
    };

    await expect(b.remplacer(ancienne.empreinte, await regenere(source))).rejects.toThrow("coupure");
    await b.nettoyer();

    const [seule, ...autres] = await stockage.mixes();
    expect(autres).toEqual([]);
    expect(seule.empreinte === ancienne.empreinte).toBe(etape !== "remplace");
    expect(await dossiers()).toEqual([seule.empreinte]);
    expect((await stockage.playlist("p"))!.mix).toEqual([seule.empreinte, "autre", seule.empreinte]);
  });

  it("refuse un Mix livré", async () => {
    const { b, source, ancienne } = await installe();
    await stockage.ajouterMix({ ...ancienne, origine: "livre" });
    await expect(b.remplacer(ancienne.empreinte, await regenere(source))).rejects.toThrow();
  });
});

describe("le morceau d'un Mix séparé (#14)", () => {
  it("est gardé dans l'entrée, et après une régénération des Charts", async () => {
    const source = golden("judge/taps");
    const b = bibliotheque();
    const { entree } = await b.importer(source, { morceau: "abc" });
    expect((await stockage.mix(entree.empreinte))!.morceau).toBe("abc");

    const chart = JSON.parse(await source.get("chart_easy.json")!.text());
    chart.notes = chart.notes.slice(1);
    const { entree: nouvelle } = await b.remplacer(entree.empreinte, new Map(source).set("chart_easy.json", new Blob([JSON.stringify(chart)])));
    expect(nouvelle.morceau).toBe("abc");
  });
});
