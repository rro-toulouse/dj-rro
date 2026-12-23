// L'export et l'import de la sauvegarde en zip (PRD M16, ticket 6 ; PRD M17, ticket 6) : format,
// versions, sections inconnues, fusion (CA-6), « Remplacer tout » et Playlists (CA-8). IndexedDB vient de fake-indexeddb, l'OPFS est en
// mémoire, la validation des Mix restaurés est celle du vrai rro_page.wasm.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { IDBFactory } from "fake-indexeddb";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Bibliotheque } from "../../src/bibliotheque/bibliotheque";
import { validerMix } from "../../src/bibliotheque/validation";
import {
  appliquerSauvegarde,
  exporterSauvegarde,
  lireSauvegarde,
  profilVierge,
} from "../../src/sauvegarde/archive";
import {
  MAGASINS,
  MIGRATIONS,
  Stockage,
  VERSION_SCHEMA,
  type Migration,
  type PassagePlaylist,
  type Score,
} from "../../src/sauvegarde/stockage";
import { etapeDuNavigateur, Qualite } from "../../src/art/qualite";
import { REGLAGES, ReglagesJoueur } from "../../src/reglages/reglages";
import { Disque } from "../bibliotheque/opfs-memoire";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";

// Les erreurs affichées se lisent en français (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

const WASM = new URL("../../../target/wasm32-unknown-unknown/release/rro_page.wasm", import.meta.url);
const module = new WebAssembly.Module(readFileSync(WASM));
const MIXES = fileURLToPath(new URL("../../../engine/tests/golden/mixes/", import.meta.url));

function golden(nom: string): Map<string, Blob> {
  const dossier = join(MIXES, nom);
  return new Map(
    readdirSync(dossier, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => {
        const chemin = join(f.parentPath, f.name);
        return [relative(dossier, chemin).split(sep).join("/"), new Blob([readFileSync(chemin)])];
      }),
  );
}

const score = (partie: string, points: number, empreinteChart = "chart-a"): Score => ({
  partie,
  empreinteChart,
  score: points,
  finieLe: 1_700_000_000_000 + points,
});

const octets = (...n: number[]) => Uint8Array.from(n);

const passage = (id: string, playlist: string, total: number, difficulte = "expert"): PassagePlaylist => ({
  id,
  playlist,
  difficulte,
  parties: [`${id}-1`, `${id}-2`],
  total,
  finiLe: 1_700_000_000_000 + total,
});

/** Un profil : sa base, son OPFS et sa Bibliothèque. */
interface Profil {
  stockage: Stockage;
  disque: Disque;
  bibliotheque: Bibliotheque;
}

async function profil(): Promise<Profil> {
  const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
  const disque = new Disque();
  let n = 0;
  const bibliotheque = new Bibliotheque({
    opfs: disque.opfs,
    stockage,
    valider: (f) => validerMix(module, f),
    navigateur: disque.stockage(true),
    uuid: () => `id-${++n}`,
    maintenant: () => 1_700_000_000_000,
  });
  return { stockage, disque, bibliotheque };
}

/** Les fichiers d'un zip, par chemin. */
const contenu = (zip: Uint8Array) => unzipSync(zip);

/** Le zip `fichiers`, chacun en texte ou en octets. */
const zipDe = (fichiers: Record<string, string | Uint8Array>) =>
  zipSync(Object.fromEntries(Object.entries(fichiers).map(([c, v]) => [c, typeof v === "string" ? strToU8(v) : v])));

const lecture = { fabrique: new IDBFactory() };

let a: Profil;

beforeEach(async () => {
  a = await profil();
});

describe("exporterSauvegarde", () => {
  it("écrit sauvegarde.json avec la version du schéma, les scores, les Enregistrements et les réglages", async () => {
    await a.stockage.enregistrerPartie(score("p1", 10), octets(1, 2, 3));
    await a.stockage.ecrireReglage("volume", 40);

    const zip = contenu(await exporterSauvegarde(a.stockage, null));

    expect(JSON.parse(strFromU8(zip["sauvegarde.json"]))).toMatchObject({ version: VERSION_SCHEMA });
    expect(JSON.parse(strFromU8(zip["scores.json"]))).toEqual([score("p1", 10)]);
    expect(zip["enregistrements/p1"]).toEqual(octets(1, 2, 3));
    expect(JSON.parse(strFromU8(zip["reglages.json"]))).toEqual({ volume: 40 });
    expect(Object.keys(zip).some((c) => c.startsWith("mixes/") || c === "bibliotheque.json")).toBe(false);
  });

  it("met la calibration des platines dans reglages.json, avec les autres Réglages (PRD M15, ticket 4)", async () => {
    const reglages = await ReglagesJoueur.charger(a.stockage);
    const xbox = { facteur: 0.03, crossfaderMin: -30_000, crossfaderMax: 31_000, zoneMorte: 2 };
    await reglages.changerCalibration("xbox", xbox);

    const zip = contenu(await exporterSauvegarde(a.stockage, null));

    expect(JSON.parse(strFromU8(zip["reglages.json"]))).toEqual({ [REGLAGES.calibrations]: { xbox } });
  });

  it("met la langue dans reglages.json (PRD M18)", async () => {
    const reglages = await ReglagesJoueur.charger(a.stockage);
    await reglages.changerLangue("fr");

    const zip = contenu(await exporterSauvegarde(a.stockage, null));

    expect(JSON.parse(strFromU8(zip["reglages.json"]))).toEqual({ [REGLAGES.langue]: "fr" });
  });

  it("garde la netteté choisie de l'export à l'import", async () => {
    await (await ReglagesJoueur.charger(a.stockage)).changerNettete("moyenne");

    const zip = await exporterSauvegarde(a.stockage, null);

    const b = await profil();
    await appliquerSauvegarde(b.stockage, b.bibliotheque, await lireSauvegarde(zip, lecture), "fusion");
    expect((await ReglagesJoueur.charger(b.stockage)).nettete).toBe("moyenne");
  });

  it("n'emporte pas l'étape de qualité : elle décrit la machine (ADR 0017)", async () => {
    const valeurs = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (cle: string) => valeurs.get(cle) ?? null,
      setItem: (cle: string, valeur: string) => valeurs.set(cle, valeur),
    });
    try {
      const avant = contenu(await exporterSauvegarde(a.stockage, null));
      const qualite = new Qualite(null, etapeDuNavigateur);
      for (let i = 0; i < 60; i++) {
        qualite.mesurer(30);
      }
      expect(valeurs.size).toBe(1);

      const zip = contenu(await exporterSauvegarde(a.stockage, null));

      expect(Object.keys(zip)).toEqual(Object.keys(avant));
      expect(zip["reglages.json"]).toEqual(avant["reglages.json"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("écrit les Playlists et leurs Passages dans playlists.json", async () => {
    const liste = await a.stockage.creerPlaylist("Soirée", ["aaa", "bbb", "aaa"], { id: "l1", maintenant: 5 });
    await a.stockage.enregistrerPassage(passage("q1", "l1", 300));

    const zip = contenu(await exporterSauvegarde(a.stockage, null));

    expect(JSON.parse(strFromU8(zip["playlists.json"]))).toEqual({ playlists: [liste], passages: [passage("q1", "l1", 300)] });
    expect(Object.keys(zip)).not.toContain("passagesPlaylist.json");
  });

  it("ajoute, au choix, les Mix importés : leur entrée et leurs fichiers", async () => {
    const { entree } = await a.bibliotheque.importer(golden("judge/taps"));

    const zip = contenu(await exporterSauvegarde(a.stockage, a.bibliotheque));

    expect(JSON.parse(strFromU8(zip["bibliotheque.json"]))).toEqual([entree]);
    expect(Object.keys(zip)).toContain(`mixes/${entree.empreinte}/mix.json`);
    expect(Object.keys(zip)).toContain(`mixes/${entree.empreinte}/green.flac`);
  });

  it("n'emporte pas les Mix livrés, seulement leurs scores et leurs Enregistrements (PRD M17, ticket 3)", async () => {
    const importe = (await a.bibliotheque.importer(golden("judge/taps"))).entree;
    const livre = { ...(await a.bibliotheque.importer(golden("judge/tenue"))).entree, origine: "livre" as const };
    await a.stockage.ajouterMix(livre);
    await a.stockage.enregistrerPartie(score("p1", 10, livre.charts[0].empreinteChart), octets(4, 5));

    const zip = contenu(await exporterSauvegarde(a.stockage, a.bibliotheque));

    expect(JSON.parse(strFromU8(zip["bibliotheque.json"]))).toEqual([importe]);
    expect(Object.keys(zip).filter((c) => c.startsWith(`mixes/${livre.empreinte}/`))).toEqual([]);
    expect(JSON.parse(strFromU8(zip["scores.json"]))).toEqual([score("p1", 10, livre.charts[0].empreinteChart)]);
    expect(zip["enregistrements/p1"]).toEqual(octets(4, 5));
  });
});

/** La méthode de compression de l'entrée `nom` du zip (0 : stockée), lue dans son en-tête local. */
function methode(zip: Uint8Array, nom: string): number {
  const vue = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  for (let i = 0; i + 30 <= zip.length; ) {
    if (vue.getUint32(i, true) !== 0x04034b50) {
      break;
    }
    const taille = vue.getUint32(i + 18, true);
    const longueurNom = vue.getUint16(i + 26, true);
    const extra = vue.getUint16(i + 28, true);
    if (strFromU8(zip.subarray(i + 30, i + 30 + longueurNom)) === nom) {
      return vue.getUint16(i + 8, true);
    }
    i += 30 + longueurNom + extra + taille;
  }
  throw new Error(`${nom} absent du zip`);
}

describe("exporterSauvegarde d'un Mix en Opus (PRD M17)", () => {
  it("stocke les .opus sans compression, comme les .flac", async () => {
    const { entree } = await a.bibliotheque.importer(golden("opus/sinus-3-lanes"));

    const zip = await exporterSauvegarde(a.stockage, a.bibliotheque);

    for (const lane of ["green", "blue", "red"]) {
      expect(methode(zip, `mixes/${entree.empreinte}/${lane}.opus`), lane).toBe(0);
    }
    expect(methode(zip, `mixes/${entree.empreinte}/mix.json`)).not.toBe(0);
  });
});

describe("lireSauvegarde", () => {
  it("relit ce que l'export a écrit", async () => {
    await a.stockage.enregistrerPartie(score("p1", 10), octets(1, 2, 3));
    await a.stockage.ecrireReglage("clavier", { green: "KeyS" });

    const lue = await lireSauvegarde(await exporterSauvegarde(a.stockage, null), lecture);

    expect(lue.version).toBe(VERSION_SCHEMA);
    expect(lue.scores).toEqual([score("p1", 10)]);
    expect(lue.enregistrements).toEqual([{ partie: "p1", donnees: octets(1, 2, 3) }]);
    expect(lue.reglages).toEqual([["clavier", { green: "KeyS" }]]);
    expect(lue.mixes).toBeNull();
    expect(lue.playlists).toEqual([]);
    expect(lue.passagesPlaylist).toEqual([]);
    expect(lue.messages).toEqual([]);
  });

  it("relit les Playlists et leurs Passages", async () => {
    const liste = await a.stockage.creerPlaylist("Soirée", ["aaa", "aaa"], { id: "l1", maintenant: 5 });
    await a.stockage.enregistrerPassage(passage("q1", "l1", 300));

    const lue = await lireSauvegarde(await exporterSauvegarde(a.stockage, null), lecture);

    expect(lue.playlists).toEqual([liste]);
    expect(lue.passagesPlaylist).toEqual([passage("q1", "l1", 300)]);
  });

  it("refuse une section playlists.json illisible", async () => {
    const zip = contenu(await exporterSauvegarde(a.stockage, null));
    zip["playlists.json"] = strToU8(JSON.stringify([]));
    await expect(lireSauvegarde(zipSync(zip), lecture)).rejects.toThrow(/playlists\.json/);
  });

  it("CA-8 : une sauvegarde v1 passe par la migration v1 → v2", async () => {
    const zip = zipDe({
      "sauvegarde.json": JSON.stringify({ jeu: "dj-rro", version: 1 }),
      "scores.json": JSON.stringify([score("p1", 10)]),
      "enregistrements/p1": octets(7),
      "reglages.json": JSON.stringify({ volume: 40 }),
      // Une section que la v1 n'a pas : ignorée.
      "playlists.json": JSON.stringify({ playlists: [], passages: [] }),
    });

    const lue = await lireSauvegarde(zip, lecture);

    expect(lue.version).toBe(1);
    expect(lue.scores).toEqual([score("p1", 10)]);
    expect(lue.enregistrements).toEqual([{ partie: "p1", donnees: octets(7) }]);
    expect(lue.reglages).toEqual([["volume", 40]]);
    expect(lue.playlists).toEqual([]);
    expect(lue.passagesPlaylist).toEqual([]);
    expect(lue.messages).toEqual(["Section inconnue ignorée : « playlists.json »."]);
  });

  it("refuse une sauvegarde plus récente que le jeu", async () => {
    const zip = zipDe({ "sauvegarde.json": JSON.stringify({ version: VERSION_SCHEMA + 1 }) });
    await expect(lireSauvegarde(zip, lecture)).rejects.toThrow(/plus récente/);
  });

  it("refuse un zip sans sauvegarde.json", async () => {
    await expect(lireSauvegarde(zipDe({ "mix.json": "{}" }), lecture)).rejects.toThrow(/sauvegarde\.json/);
  });

  it("refuse un fichier qui n'est pas un zip", async () => {
    await expect(lireSauvegarde(octets(1, 2, 3), lecture)).rejects.toThrow(/zip/i);
  });

  it("fait passer une sauvegarde plus ancienne par les migrations", async () => {
    // Une v2 fictive : chaque score gagne un mode de jeu.
    const versV2: Migration = (_base, tx) => {
      const curseur = tx.objectStore(MAGASINS.scores).openCursor();
      curseur.onsuccess = () => {
        const c = curseur.result;
        if (c) {
          c.update({ ...c.value, mode: "solo" });
          c.continue();
        }
      };
    };
    await a.stockage.ajouterScore(score("p1", 10));
    const zip = await exporterSauvegarde(a.stockage, null);

    const lue = await lireSauvegarde(zip, { fabrique: new IDBFactory(), migrations: [...MIGRATIONS, versV2] });

    expect(lue.version).toBe(VERSION_SCHEMA);
    expect(lue.scores).toEqual([{ ...score("p1", 10), mode: "solo" }]);
  });

  it("ignore les sections inconnues, avec un message", async () => {
    await a.stockage.ajouterScore(score("p1", 10));
    const zip = contenu(await exporterSauvegarde(a.stockage, null));
    zip["inconnu.json"] = strToU8("[]");
    zip["themes/neon.json"] = strToU8("{}");

    const lue = await lireSauvegarde(zipSync(zip), lecture);

    expect(lue.scores).toEqual([score("p1", 10)]);
    expect(lue.messages).toHaveLength(2);
    expect(lue.messages.join("\n")).toMatch(/inconnu\.json/);
    expect(lue.messages.join("\n")).toMatch(/themes/);
  });
});

describe("profilVierge", () => {
  it("est vrai sans score, Enregistrement, réglage ni Mix", async () => {
    expect(await profilVierge(a.stockage)).toBe(true);
    await a.stockage.ecrireReglage("volume", 40);
    expect(await profilVierge(a.stockage)).toBe(false);
  });

  it("est faux avec une Playlist", async () => {
    await a.stockage.creerPlaylist("Soirée", []);
    expect(await profilVierge(a.stockage)).toBe(false);
  });
});

describe("appliquerSauvegarde", () => {
  it("CA-6 : la fusion fait l'union des scores, sans doublon, et ajoute les Mix manquants", async () => {
    const taps = await a.bibliotheque.importer(golden("judge/taps"));
    await a.stockage.enregistrerPartie(score("p1", 10), octets(1));
    await a.stockage.enregistrerPartie(score("p2", 20), octets(2));
    const b = await profil();
    await b.bibliotheque.importer(golden("judge/taps"));
    const tenue = await b.bibliotheque.importer(golden("judge/tenue"));
    await b.stockage.enregistrerPartie(score("p2", 20), octets(2));
    await b.stockage.enregistrerPartie(score("p3", 30, "chart-b"), octets(3));

    const lue = await lireSauvegarde(await exporterSauvegarde(b.stockage, b.bibliotheque), lecture);
    await appliquerSauvegarde(a.stockage, a.bibliotheque, lue, "fusion");

    const scores = await a.stockage.tousLesScores();
    expect(scores.map((s) => s.partie)).toEqual(["p1", "p2", "p3"]);
    expect((await a.stockage.partiesEnregistrees()).sort()).toEqual(["p1", "p2", "p3"]);
    expect((await a.stockage.enregistrement("p3"))?.donnees).toEqual(octets(3));
    const mixes = await a.stockage.mixes();
    expect(mixes.map((m) => m.empreinte).sort()).toEqual([taps.entree.empreinte, tenue.entree.empreinte].sort());
    expect(await a.stockage.mix(tenue.entree.empreinte)).toEqual(tenue.entree);
    expect([...(await a.bibliotheque.fichiers(tenue.entree.empreinte)).keys()].sort()).toEqual(
      [...(await b.bibliotheque.fichiers(tenue.entree.empreinte)).keys()].sort(),
    );
  });

  it("à la fusion, les réglages de la sauvegarde remplacent ceux du profil", async () => {
    await a.stockage.ecrireReglage("volume", 40);
    await a.stockage.ecrireReglage("clavier", { green: "KeyS" });
    const b = await profil();
    await b.stockage.ecrireReglage("volume", 70);

    await appliquerSauvegarde(a.stockage, a.bibliotheque, await lireSauvegarde(await exporterSauvegarde(b.stockage, null), lecture), "fusion");

    expect(await a.stockage.reglage("volume", 100)).toBe(70);
    expect(await a.stockage.reglage("clavier", null)).toBeNull();
  });

  it("« Remplacer tout » efface les scores, Enregistrements et Mix du profil absents de la sauvegarde", async () => {
    const taps = await a.bibliotheque.importer(golden("judge/taps"));
    await a.stockage.enregistrerPartie(score("p1", 10), octets(1));
    const b = await profil();
    const tenue = await b.bibliotheque.importer(golden("judge/tenue"));
    await b.stockage.enregistrerPartie(score("p3", 30), octets(3));

    await appliquerSauvegarde(a.stockage, a.bibliotheque, await lireSauvegarde(await exporterSauvegarde(b.stockage, b.bibliotheque), lecture), "remplacer");

    expect((await a.stockage.tousLesScores()).map((s) => s.partie)).toEqual(["p3"]);
    expect(await a.stockage.partiesEnregistrees()).toEqual(["p3"]);
    expect((await a.stockage.mixes()).map((m) => m.empreinte)).toEqual([tenue.entree.empreinte]);
    expect(a.disque.racine.chemins().some((c) => c.includes(taps.entree.empreinte))).toBe(false);
  });

  it("« Remplacer tout » garde les Mix du profil si la sauvegarde n'en porte pas", async () => {
    const taps = await a.bibliotheque.importer(golden("judge/taps"));
    const b = await profil();

    await appliquerSauvegarde(a.stockage, a.bibliotheque, await lireSauvegarde(await exporterSauvegarde(b.stockage, null), lecture), "remplacer");

    expect((await a.stockage.mixes()).map((m) => m.empreinte)).toEqual([taps.entree.empreinte]);
  });

  it("un Mix dont les fichiers ne redonnent pas l'Empreinte n'est pas restauré, avec un message", async () => {
    const b = await profil();
    const tenue = await b.bibliotheque.importer(golden("judge/tenue"));
    const zip = contenu(await exporterSauvegarde(b.stockage, b.bibliotheque));
    zip[`mixes/${tenue.entree.empreinte}/chart_easy.json`] = readFileSync(join(MIXES, "judge/taps/chart_easy.json"));

    const messages = await appliquerSauvegarde(a.stockage, a.bibliotheque, await lireSauvegarde(zipSync(zip), lecture), "fusion");

    expect(await a.stockage.mixes()).toEqual([]);
    expect(messages.join("\n")).toMatch(/Empreinte/);
    expect(a.disque.racine.chemins().filter((c) => c.startsWith("mixes/") || c.startsWith("import/"))).toEqual([]);
  });

  it("la fusion ajoute les Playlists et les Passages, dédoublonnés par identifiant", async () => {
    await a.stockage.creerPlaylist("Mienne", ["aaa"], { id: "l1", maintenant: 1 });
    await a.stockage.enregistrerPassage(passage("q1", "l1", 100));
    const b = await profil();
    await b.stockage.creerPlaylist("Même identifiant, autre nom", ["bbb"], { id: "l1", maintenant: 2 });
    const autre = await b.stockage.creerPlaylist("Autre", ["ccc"], { id: "l2", maintenant: 3 });
    await b.stockage.enregistrerPassage(passage("q1", "l1", 999));
    await b.stockage.enregistrerPassage(passage("q2", "l2", 200));

    await appliquerSauvegarde(a.stockage, a.bibliotheque, await lireSauvegarde(await exporterSauvegarde(b.stockage, null), lecture), "fusion");

    expect(await a.stockage.playlists()).toEqual([{ id: "l1", nom: "Mienne", mix: ["aaa"], creeeLe: 1, modifieeLe: 1 }, autre]);
    expect(await a.stockage.passages("l1")).toEqual([passage("q1", "l1", 100)]);
    expect(await a.stockage.passages("l2")).toEqual([passage("q2", "l2", 200)]);
  });

  it("« Remplacer tout » remplace les Playlists et les Passages", async () => {
    await a.stockage.creerPlaylist("Mienne", ["aaa"], { id: "l1" });
    await a.stockage.enregistrerPassage(passage("q1", "l1", 100));
    const b = await profil();
    const autre = await b.stockage.creerPlaylist("Autre", ["ccc"], { id: "l2", maintenant: 3 });
    await b.stockage.enregistrerPassage(passage("q2", "l2", 200));

    await appliquerSauvegarde(a.stockage, a.bibliotheque, await lireSauvegarde(await exporterSauvegarde(b.stockage, null), lecture), "remplacer");

    expect(await a.stockage.playlists()).toEqual([autre]);
    expect(await a.stockage.passages("l1")).toEqual([]);
    expect(await a.stockage.passages("l2")).toEqual([passage("q2", "l2", 200)]);
  });

  it("un export suivi d'un import dans un profil vierge redonne le même état", async () => {
    const taps = await a.bibliotheque.importer(golden("judge/taps"));
    await a.stockage.enregistrerPartie(score("p1", 10, taps.entree.charts[0].empreinteChart), octets(1, 2));
    await a.stockage.ecrireReglage("volume", 40);
    await a.stockage.creerPlaylist("Soirée", [taps.entree.empreinte, taps.entree.empreinte], { id: "l1", maintenant: 5 });
    await a.stockage.enregistrerPassage(passage("q1", "l1", 300));
    const b = await profil();

    await appliquerSauvegarde(b.stockage, b.bibliotheque, await lireSauvegarde(await exporterSauvegarde(a.stockage, a.bibliotheque), lecture), "fusion");

    // CA-8 : l'export suivi d'un import garde les Playlists et leurs Passages.
    expect(await b.stockage.playlists()).toEqual(await a.stockage.playlists());
    expect(await b.stockage.passages("l1")).toEqual([passage("q1", "l1", 300)]);
    expect(await b.stockage.tousLesScores()).toEqual(await a.stockage.tousLesScores());
    expect(await b.stockage.enregistrement("p1")).toEqual(await a.stockage.enregistrement("p1"));
    expect(await b.stockage.mixes()).toEqual(await a.stockage.mixes());
    expect(await b.stockage.reglage("volume", 100)).toBe(40);
    expect(b.disque.racine.chemins()).toEqual(a.disque.racine.chemins());
  });
});
