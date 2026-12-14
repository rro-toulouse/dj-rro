// Le stockage IndexedDB du joueur (PRD M16, ticket 1 ; PRD M17, ticket 6) : schéma versionné,
// migrations et façade.
// `fake-indexeddb` donne à chaque test une base neuve, dans Node.

import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import {
  MAGASINS,
  MIGRATIONS,
  PARTIES_GARDEES,
  Stockage,
  VERSION_SCHEMA,
  type EntreeBibliotheque,
  type Migration,
  type PassagePlaylist,
  type Score,
} from "../../src/sauvegarde/stockage";

const mix = (empreinte: string, titre = "Titre"): EntreeBibliotheque => ({
  empreinte,
  titre,
  artiste: "Artiste",
  charts: [
    { difficulte: "easy", empreinteChart: `${empreinte}-easy` },
    { difficulte: "expert", empreinteChart: `${empreinte}-expert` },
  ],
  importeLe: 1_700_000_000_000,
});

const score = (partie: string, empreinteChart: string, points: number): Score => ({
  partie,
  empreinteChart,
  score: points,
  finieLe: 1_700_000_000_000,
});

/** Les noms des magasins d'objets d'une base, triés. */
function magasins(base: IDBDatabase): string[] {
  return [...base.objectStoreNames].sort();
}

describe("schéma v2", () => {
  it("est à la version 2, avec une migration par version", () => {
    expect(VERSION_SCHEMA).toBe(2);
    expect(MIGRATIONS).toHaveLength(VERSION_SCHEMA);
  });

  it("crée la Bibliothèque, les scores, les Enregistrements, les réglages, les Playlists et leurs Passages", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    expect(stockage.version).toBe(2);
    expect(magasins(stockage.base)).toEqual([...Object.values(MAGASINS)].sort());
    expect(magasins(stockage.base)).toEqual(
      ["bibliotheque", "enregistrements", "passagesPlaylist", "playlists", "reglages", "scores"],
    );
    stockage.fermer();
  });

  it("indexe les scores par Empreinte de Chart, les Passages par Playlist", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    const tx = stockage.base.transaction([MAGASINS.scores, MAGASINS.passagesPlaylist]);
    expect([...tx.objectStore(MAGASINS.scores).indexNames]).toContain("empreinteChart");
    expect([...tx.objectStore(MAGASINS.passagesPlaylist).indexNames]).toContain("playlist");
    stockage.fermer();
  });
});

describe("migrations", () => {
  it("CA-8 : la migration v1 → v2 garde les données existantes et ajoute les Playlists", async () => {
    const fabrique = new IDBFactory();
    const v1 = await Stockage.ouvrir({ fabrique, nom: "profil", migrations: MIGRATIONS.slice(0, 1) });
    expect(v1.version).toBe(1);
    expect(magasins(v1.base)).not.toContain(MAGASINS.playlists);
    await v1.ajouterMix(mix("aaa"));
    await v1.enregistrerPartie(score("p1", "chart-x", 1200), new Uint8Array([1, 2, 3]));
    await v1.ecrireReglage("volume", 0.5);
    v1.fermer();

    const v2 = await Stockage.ouvrir({ fabrique, nom: "profil" });
    expect(v2.version).toBe(2);
    expect(await v2.mix("aaa")).toEqual(mix("aaa"));
    expect(await v2.scores("chart-x")).toEqual([score("p1", "chart-x", 1200)]);
    expect(await v2.enregistrement("p1")).toEqual({ partie: "p1", donnees: new Uint8Array([1, 2, 3]) });
    expect(await v2.reglage("volume", 1)).toBe(0.5);
    expect(await v2.playlists()).toEqual([]);
    const liste = await v2.creerPlaylist("Soirée", ["aaa"], { id: "l1", maintenant: 5 });
    expect(await v2.playlists()).toEqual([liste]);
    v2.fermer();
  });

  it("CA-4 : une migration de schéma garde les données existantes", async () => {
    const fabrique = new IDBFactory();
    const avant = await Stockage.ouvrir({ fabrique, nom: "profil" });
    await avant.ajouterMix(mix("aaa"));
    await avant.ajouterScore(score("p1", "chart-x", 1200));
    await avant.ajouterEnregistrement({ partie: "p1", donnees: new Uint8Array([1, 2, 3]) });
    await avant.ecrireReglage("volume", 0.5);
    await avant.creerPlaylist("Soirée", ["aaa", "aaa"], { id: "l1", maintenant: 5 });
    avant.fermer();

    // Une version suivante de test.
    const suivante: Migration = (base) => {
      base.createObjectStore("themes", { keyPath: "id" });
    };
    const apres = await Stockage.ouvrir({ fabrique, nom: "profil", migrations: [...MIGRATIONS, suivante] });
    expect(apres.version).toBe(VERSION_SCHEMA + 1);
    expect(magasins(apres.base)).toContain("themes");
    expect(await apres.mix("aaa")).toEqual(mix("aaa"));
    expect(await apres.scores("chart-x")).toEqual([score("p1", "chart-x", 1200)]);
    expect(await apres.enregistrement("p1")).toEqual({ partie: "p1", donnees: new Uint8Array([1, 2, 3]) });
    expect(await apres.reglage("volume", 1)).toBe(0.5);
    expect((await apres.playlist("l1"))?.mix).toEqual(["aaa", "aaa"]);
    apres.fermer();
  });

  it("n'applique que les migrations postérieures à la version de la base, dans l'ordre", async () => {
    const fabrique = new IDBFactory();
    const appliquees: number[] = [];
    const trace =
      (n: number): Migration =>
      () => {
        appliquees.push(n);
      };
    (await Stockage.ouvrir({ fabrique, migrations: [trace(1)] })).fermer();
    (await Stockage.ouvrir({ fabrique, migrations: [trace(1), trace(2), trace(3)] })).fermer();
    expect(appliquees).toEqual([1, 2, 3]);
  });

  it("donne la transaction de mise à jour, pour transformer les données", async () => {
    const fabrique = new IDBFactory();
    const v1 = await Stockage.ouvrir({ fabrique });
    await v1.ajouterMix(mix("aaa", "ancien"));
    v1.fermer();
    const renomme: Migration = (_base, tx) => {
      const bib = tx.objectStore(MAGASINS.bibliotheque);
      bib.get("aaa").onsuccess = (e) => {
        const entree = (e.target as IDBRequest<EntreeBibliotheque>).result;
        bib.put({ ...entree, titre: "nouveau" });
      };
    };
    const v2 = await Stockage.ouvrir({ fabrique, migrations: [...MIGRATIONS, renomme] });
    expect((await v2.mix("aaa"))?.titre).toBe("nouveau");
    v2.fermer();
  });

  it("refuse une base plus récente que le jeu", async () => {
    const fabrique = new IDBFactory();
    const v2: Migration = () => {};
    (await Stockage.ouvrir({ fabrique, migrations: [...MIGRATIONS, v2] })).fermer();
    await expect(Stockage.ouvrir({ fabrique })).rejects.toMatchObject({ name: "VersionError" });
  });

  it("annule toute la mise à jour si une migration échoue", async () => {
    const fabrique = new IDBFactory();
    const v1 = await Stockage.ouvrir({ fabrique });
    await v1.ajouterMix(mix("aaa"));
    v1.fermer();
    const casse: Migration = (base) => {
      base.createObjectStore("themes");
      throw new Error("migration cassée");
    };
    await expect(Stockage.ouvrir({ fabrique, migrations: [...MIGRATIONS, casse] })).rejects.toThrow();
    const encore = await Stockage.ouvrir({ fabrique });
    expect(encore.version).toBe(VERSION_SCHEMA);
    expect(magasins(encore.base)).not.toContain("themes");
    expect(await encore.mix("aaa")).toEqual(mix("aaa"));
    encore.fermer();
  });
});

describe("façade", () => {
  it("Bibliothèque : une entrée par Mix, par Empreinte", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    expect(await stockage.mixes()).toEqual([]);
    expect(await stockage.mix("aaa")).toBeUndefined();
    await stockage.ajouterMix(mix("aaa", "un"));
    await stockage.ajouterMix(mix("bbb", "deux"));
    await stockage.ajouterMix(mix("aaa", "un, renommé"));
    expect(await stockage.mixes()).toEqual([mix("aaa", "un, renommé"), mix("bbb", "deux")]);
    await stockage.supprimerMix("aaa");
    expect(await stockage.mixes()).toEqual([mix("bbb", "deux")]);
    stockage.fermer();
  });

  it("scores : l'historique d'une Empreinte de Chart et son meilleur score", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    expect(await stockage.meilleurScore("x")).toBeUndefined();
    await stockage.ajouterScore(score("p1", "x", 900));
    await stockage.ajouterScore(score("p2", "y", 5000));
    await stockage.ajouterScore(score("p3", "x", 1500));
    await stockage.ajouterScore(score("p4", "x", 1100));
    const historique = await stockage.scores("x");
    expect(historique.map((s) => s.partie).sort()).toEqual(["p1", "p3", "p4"]);
    expect(await stockage.meilleurScore("x")).toEqual(score("p3", "x", 1500));
    expect(await stockage.tousLesScores()).toHaveLength(4);
    stockage.fermer();
  });

  it("scores : un même identifiant de Partie n'est gardé qu'une fois", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    await stockage.ajouterScore(score("p1", "x", 900));
    await stockage.ajouterScore(score("p1", "x", 900));
    expect(await stockage.scores("x")).toHaveLength(1);
    stockage.fermer();
  });

  it("Enregistrements : par identifiant de Partie", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    await stockage.ajouterEnregistrement({ partie: "p1", donnees: new Uint8Array([9]) });
    await stockage.ajouterEnregistrement({ partie: "p2", donnees: new Uint8Array([8]) });
    expect(await stockage.partiesEnregistrees()).toEqual(["p1", "p2"]);
    await stockage.supprimerEnregistrement("p1");
    expect(await stockage.enregistrement("p1")).toBeUndefined();
    expect(await stockage.enregistrement("p2")).toEqual({ partie: "p2", donnees: new Uint8Array([8]) });
    stockage.fermer();
  });

  it("réglages : un réglage absent vaut sa valeur par défaut, sans migration", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    expect(await stockage.reglage("volume", 1)).toBe(1);
    await stockage.ecrireReglage("volume", 0.25);
    await stockage.ecrireReglage("mapping", { scratch: "KeyA" });
    expect(await stockage.reglage("volume", 1)).toBe(0.25);
    expect(await stockage.reglage("mapping", {})).toEqual({ scratch: "KeyA" });
    expect(await stockage.reglage("langue", "fr")).toBe("fr");
    stockage.fermer();
  });

  it("garde les données d'une ouverture à l'autre", async () => {
    const fabrique = new IDBFactory();
    const premiere = await Stockage.ouvrir({ fabrique });
    await premiere.ajouterMix(mix("aaa"));
    premiere.fermer();
    const seconde = await Stockage.ouvrir({ fabrique });
    expect(await seconde.mixes()).toEqual([mix("aaa")]);
    seconde.fermer();
  });
});

describe("Partie finie (PRD M16, ticket 3)", () => {
  const finie = (partie: string, empreinteChart: string, points: number, finieLe: number): Score => ({
    partie,
    empreinteChart,
    score: points,
    finieLe,
  });
  const donnees = (partie: string) => new Uint8Array(new TextEncoder().encode(partie));

  it("garde le score et l'Enregistrement d'une Partie finie", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    await stockage.enregistrerPartie(finie("p1", "a-expert", 300, 1), donnees("p1"));
    expect(await stockage.scores("a-expert")).toEqual([finie("p1", "a-expert", 300, 1)]);
    expect(await stockage.enregistrement("p1")).toEqual({ partie: "p1", donnees: donnees("p1") });
    stockage.fermer();
  });

  it(`rétention : seuls le meilleur de chaque Empreinte de Chart et les ${PARTIES_GARDEES} dernières Parties gardent leur Enregistrement`, async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    // Le meilleur de B est la plus ancienne Partie.
    await stockage.enregistrerPartie(finie("b", "b-easy", 5, 0), donnees("b"));
    const id = (i: number) => `a${String(i).padStart(2, "0")}`;
    for (let i = 0; i < 25; i++) {
      // Le meilleur de A est la troisième Partie.
      await stockage.enregistrerPartie(finie(id(i), "a-expert", i === 2 ? 1_000 : 10 + i, 100 + i), donnees(id(i)));
    }

    const gardes = ["a02", ...Array.from({ length: 20 }, (_, k) => id(k + 5)), "b"].sort();
    expect((await stockage.partiesEnregistrees()).sort()).toEqual(gardes);
    // Tous les scores restent : c'est l'historique.
    expect(await stockage.tousLesScores()).toHaveLength(26);
    expect((await stockage.meilleurScore("a-expert"))?.partie).toBe("a02");
    stockage.fermer();
  });

  it("rétention : un nouveau meilleur score libère l'Enregistrement de l'ancien s'il n'est plus des derniers", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    await stockage.enregistrerPartie(finie("ancien", "a-expert", 500, 0), donnees("ancien"));
    for (let i = 0; i < PARTIES_GARDEES; i++) {
      await stockage.enregistrerPartie(finie(`p${String(i).padStart(2, "0")}`, "a-expert", 1, 10 + i), donnees("p"));
    }
    expect(await stockage.partiesEnregistrees()).toContain("ancien");

    await stockage.enregistrerPartie(finie("record", "a-expert", 900, 100), donnees("record"));

    const gardes = await stockage.partiesEnregistrees();
    expect(gardes).not.toContain("ancien");
    expect(gardes).toContain("record");
    expect(gardes).toHaveLength(PARTIES_GARDEES);
    stockage.fermer();
  });
});

describe("Playlists (PRD M17, ticket 6)", () => {
  const passage = (id: string, playlist: string, difficulte: string, total: number, finiLe = 10): PassagePlaylist => ({
    id,
    playlist,
    difficulte,
    parties: [`${id}-1`, `${id}-2`],
    total,
    finiLe,
  });

  it("crée une Playlist : un nom, des Mix dans l'ordre, un même Mix deux fois, ses dates", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    const liste = await stockage.creerPlaylist("Soirée", ["bbb", "aaa", "bbb"], { id: "l1", maintenant: 100 });
    expect(liste).toEqual({ id: "l1", nom: "Soirée", mix: ["bbb", "aaa", "bbb"], creeeLe: 100, modifieeLe: 100 });
    expect(await stockage.playlist("l1")).toEqual(liste);
    expect(await stockage.playlist("absente")).toBeUndefined();
    stockage.fermer();
  });

  it("donne à une Playlist un identifiant neuf par défaut", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    const un = await stockage.creerPlaylist("Un", []);
    const deux = await stockage.creerPlaylist("Deux", []);
    expect(un.id).not.toBe(deux.id);
    expect((await stockage.playlists()).map((l) => l.nom).sort()).toEqual(["Deux", "Un"]);
    stockage.fermer();
  });

  it("renomme une Playlist et date la modification", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    await stockage.creerPlaylist("Soirée", ["aaa"], { id: "l1", maintenant: 100 });
    await stockage.renommerPlaylist("l1", "Nuit", 200);
    expect(await stockage.playlist("l1")).toEqual({ id: "l1", nom: "Nuit", mix: ["aaa"], creeeLe: 100, modifieeLe: 200 });
    await expect(stockage.renommerPlaylist("absente", "x")).rejects.toThrow(/Playlist/);
    stockage.fermer();
  });

  it("réordonne les Mix d'une Playlist, sans en ajouter ni en retirer", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    await stockage.creerPlaylist("Soirée", ["aaa", "bbb", "aaa"], { id: "l1", maintenant: 100 });
    await stockage.reordonnerPlaylist("l1", ["aaa", "aaa", "bbb"], 300);
    expect(await stockage.playlist("l1")).toMatchObject({ mix: ["aaa", "aaa", "bbb"], modifieeLe: 300 });
    await expect(stockage.reordonnerPlaylist("l1", ["aaa", "bbb", "bbb"])).rejects.toThrow(/reorder/);
    await expect(stockage.reordonnerPlaylist("l1", ["aaa", "bbb"])).rejects.toThrow(/reorder/);
    expect((await stockage.playlist("l1"))?.mix).toEqual(["aaa", "aaa", "bbb"]);
    stockage.fermer();
  });

  it("ajoute un Mix à la fin d'une Playlist, même s'il y est déjà, et en retire un par sa place (PRD M17, ticket 7)", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    await stockage.creerPlaylist("Soirée", ["aaa"], { id: "l1", maintenant: 100 });
    await stockage.ajouterMixPlaylist("l1", "bbb", 200);
    await stockage.ajouterMixPlaylist("l1", "aaa", 300);
    expect(await stockage.playlist("l1")).toMatchObject({ mix: ["aaa", "bbb", "aaa"], modifieeLe: 300 });
    await stockage.retirerMixPlaylist("l1", 0, 400);
    expect(await stockage.playlist("l1")).toMatchObject({ mix: ["bbb", "aaa"], modifieeLe: 400 });
    await expect(stockage.retirerMixPlaylist("l1", 2)).rejects.toThrow(/place/);
    await expect(stockage.ajouterMixPlaylist("absente", "aaa")).rejects.toThrow(/Playlist/);
    stockage.fermer();
  });

  it("supprime une Playlist avec ses Passages", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    await stockage.creerPlaylist("Un", ["aaa"], { id: "l1" });
    await stockage.creerPlaylist("Deux", ["aaa"], { id: "l2" });
    await stockage.enregistrerPassage(passage("q1", "l1", "expert", 100));
    await stockage.enregistrerPassage(passage("q2", "l2", "expert", 200));
    await stockage.supprimerPlaylist("l1");
    expect((await stockage.playlists()).map((l) => l.id)).toEqual(["l2"]);
    expect(await stockage.passages("l1")).toEqual([]);
    expect(await stockage.passages("l2")).toEqual([passage("q2", "l2", "expert", 200)]);
    stockage.fermer();
  });

  it("garde les Passages d'une Playlist et son meilleur total par Difficulté", async () => {
    const stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
    await stockage.creerPlaylist("Un", ["aaa", "bbb"], { id: "l1" });
    expect(await stockage.meilleursTotaux("l1")).toEqual(new Map());
    await stockage.enregistrerPassage(passage("q1", "l1", "expert", 100));
    await stockage.enregistrerPassage(passage("q2", "l1", "expert", 300));
    await stockage.enregistrerPassage(passage("q3", "l1", "easy", 50));
    await stockage.enregistrerPassage(passage("q4", "l2", "expert", 900));
    await stockage.enregistrerPassage(passage("q5", "l1", "expert", 300));

    expect((await stockage.passages("l1")).map((p) => p.id)).toEqual(["q1", "q2", "q3", "q5"]);
    const meilleurs = await stockage.meilleursTotaux("l1");
    expect([...meilleurs.keys()].sort()).toEqual(["easy", "expert"]);
    // À égalité, le premier.
    expect(meilleurs.get("expert")).toEqual(passage("q2", "l1", "expert", 300));
    expect(meilleurs.get("easy")?.total).toBe(50);
    expect(await stockage.meilleurTotal("l1", "expert")).toEqual(passage("q2", "l1", "expert", 300));
    expect(await stockage.meilleurTotal("l1", "medium")).toBeUndefined();
    stockage.fermer();
  });
});
