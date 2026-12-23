// Le stockage IndexedDB du joueur (PRD M16, ticket 1 ; PRD M17, ticket 6 ; ADR 0017 amendé) : un
// schéma versionné, une migration par version et une façade typée en promesses, sans bibliothèque
// tierce.
//
// Magasins de la v1 :
// - `bibliotheque` : une entrée par Mix importé, de clé son Empreinte ;
// - `scores` : un score par Partie finie, de clé l'identifiant de Partie, indexé par Empreinte de
//   Chart ; tous les scores restent, c'est l'historique, et le meilleur s'en déduit ;
// - `enregistrements` : l'Enregistrement d'une Partie, de clé l'identifiant de Partie. Seuls le
//   meilleur score de chaque Empreinte de Chart et les `PARTIES_GARDEES` dernières Parties gardent
//   le leur (PRD M16, ticket 3) ;
// - `reglages` : une valeur par nom de réglage. Un réglage absent vaut sa valeur par défaut : en
//   ajouter un ne demande pas de migration.
//
// Ajoutés par la v2 (PRD M17, ticket 6) :
// - `playlists` : une Playlist par identifiant : son nom, la liste ordonnée des Empreintes de ses
//   Mix (un Mix peut y figurer deux fois) et ses dates. Pas de Difficulté : elle se choisit au
//   lancement ;
// - `passagesPlaylist` : un Passage de Playlist par identifiant, indexé par Playlist. Tous restent,
//   et le meilleur total par Difficulté s'en déduit.

import type { Licence } from "../bibliotheque/licence";

/** Les noms des magasins d'objets. */
export const MAGASINS = {
  bibliotheque: "bibliotheque",
  scores: "scores",
  enregistrements: "enregistrements",
  reglages: "reglages",
  playlists: "playlists",
  passagesPlaylist: "passagesPlaylist",
} as const;

/** L'index des scores par Empreinte de Chart. */
const PAR_EMPREINTE_CHART = "empreinteChart";

/** L'index des Passages de Playlist par Playlist. */
const PAR_PLAYLIST = "playlist";

/** Le nom de la base par défaut. */
export const NOM_BASE = "dj-rro";

/** Le Chart d'une Difficulté d'un Mix de la Bibliothèque : son Empreinte de Chart retrouve ses scores. */
export interface ChartBibliotheque {
  difficulte: string;
  empreinteChart: string;
}

/** L'entrée d'un Mix importé, ou d'un Mix livré téléchargé, dans la Bibliothèque. Ses fichiers sont dans l'OPFS, sous `mixes/<empreinte>/`. */
export interface EntreeBibliotheque {
  empreinte: string;
  titre: string;
  artiste: string;
  /** La licence de mix.json (PRD M17), s'il en a une. */
  licence?: Licence;
  /** Les Charts du Mix, un par Difficulté, dans l'ordre des Difficultés, avec leur Empreinte de Chart. */
  charts: ChartBibliotheque[];
  /** La durée du Mix, en secondes ; absente d'un Mix importé avant la v1.2.2, jusqu'à
   * `Bibliotheque.completerDurees`. */
  duree?: number;
  /** La date d'import, ou de téléchargement d'un Mix livré, en millisecondes depuis l'époque Unix. */
  importeLe: number;
  /** `"livre"` : un Mix livré (PRD M17, ticket 3), dont l'entrée et les fichiers ne sont qu'un cache ;
   * absente : un Mix importé. */
  origine?: "livre";
  /** Le SHA-256 du fichier du morceau dont les Stems sont séparés (#14), pour prévenir d'un second Import. */
  morceau?: string;
}

/** Le score d'une Partie finie. */
export interface Score {
  /** L'identifiant de la Partie : il dédoublonne les scores à la fusion de deux profils. */
  partie: string;
  empreinteChart: string;
  score: number;
  /** La fin de la Partie, en millisecondes depuis l'époque Unix. */
  finieLe: number;
}

/** Les dernières Parties finies dont l'Enregistrement est gardé, en plus des meilleurs scores. */
export const PARTIES_GARDEES = 20;

/** Le meilleur de `scores` ; à égalité, le premier. */
function meilleur(scores: Iterable<Score>): Score | undefined {
  let m: Score | undefined;
  for (const s of scores) {
    if (!m || s.score > m.score) {
      m = s;
    }
  }
  return m;
}

/**
 * Les Parties dont l'Enregistrement est gardé : le meilleur score de chaque Empreinte de Chart et
 * les `PARTIES_GARDEES` dernières finies. `scores` est dans l'ordre des identifiants de Partie,
 * celui d'IndexedDB, qui départage les égalités.
 */
export function enregistrementsGardes(scores: readonly Score[]): Set<string> {
  const parChart = new Map<string, Score[]>();
  for (const s of scores) {
    const groupe = parChart.get(s.empreinteChart);
    if (groupe) {
      groupe.push(s);
    } else {
      parChart.set(s.empreinteChart, [s]);
    }
  }
  const gardes = new Set<string>();
  for (const groupe of parChart.values()) {
    gardes.add(meilleur(groupe)!.partie);
  }
  const recents = [...scores].sort((a, b) => b.finieLe - a.finieLe || (a.partie < b.partie ? 1 : a.partie > b.partie ? -1 : 0));
  for (const s of recents.slice(0, PARTIES_GARDEES)) {
    gardes.add(s.partie);
  }
  return gardes;
}

/** Une Playlist : des Mix joués en Parties successives, à une Difficulté choisie au lancement. */
export interface Playlist {
  id: string;
  nom: string;
  /** Les Empreintes des Mix, dans l'ordre ; un Mix peut y figurer deux fois. */
  mix: string[];
  /** En millisecondes depuis l'époque Unix. */
  creeeLe: number;
  modifieeLe: number;
}

/** Un Passage de Playlist : la Playlist jouée de bout en bout, toutes ses Parties finies. */
export interface PassagePlaylist {
  /** Il dédoublonne les Passages à la fusion de deux profils. */
  id: string;
  /** L'identifiant de la Playlist. */
  playlist: string;
  difficulte: string;
  /** Les identifiants des Parties, dans l'ordre de la Playlist. */
  parties: string[];
  /** La somme des scores des Parties. */
  total: number;
  /** En millisecondes depuis l'époque Unix. */
  finiLe: number;
}

export interface OptionsPlaylist {
  /** Un identifiant neuf (`crypto.randomUUID()`) par défaut. */
  id?: string;
  /** `Date.now()` par défaut. */
  maintenant?: number;
}

/** Le Passage de meilleur total de `passages` ; à égalité, le premier. */
function meilleurPassage(passages: Iterable<PassagePlaylist>): PassagePlaylist | undefined {
  let m: PassagePlaylist | undefined;
  for (const p of passages) {
    if (!m || p.total > m.total) {
      m = p;
    }
  }
  return m;
}

/** `a` et `b` ont les mêmes éléments, chacun le même nombre de fois. */
function memesElements(a: readonly string[], b: readonly string[]): boolean {
  const tri = (l: readonly string[]) => [...l].sort().join("\0");
  return a.length === b.length && tri(a) === tri(b);
}

/** L'Enregistrement d'une Partie, compressé (`encoderEnregistrement`), gardé avec son score. */
export interface Enregistrement {
  partie: string;
  donnees: Uint8Array;
}

/** Ce qu'une sauvegarde écrit dans IndexedDB, hors Bibliothèque. */
export interface ContenuSauvegarde {
  scores: Score[];
  enregistrements: Enregistrement[];
  /** Les réglages, par nom. */
  reglages: [string, unknown][];
  playlists: Playlist[];
  passagesPlaylist: PassagePlaylist[];
}

/**
 * La migration vers une version : elle reçoit la base et la transaction de `onupgradeneeded`, et peut
 * créer des magasins comme transformer les données. Celle d'indice `i` mène à la version `i + 1`.
 */
export type Migration = (base: IDBDatabase, tx: IDBTransaction) => void;

/** v0 → v1 : les quatre magasins. */
const versV1: Migration = (base) => {
  base.createObjectStore(MAGASINS.bibliotheque, { keyPath: "empreinte" });
  const scores = base.createObjectStore(MAGASINS.scores, { keyPath: "partie" });
  scores.createIndex(PAR_EMPREINTE_CHART, PAR_EMPREINTE_CHART);
  base.createObjectStore(MAGASINS.enregistrements, { keyPath: "partie" });
  base.createObjectStore(MAGASINS.reglages);
};

/** v1 → v2 : les Playlists et leurs Passages (PRD M17, ticket 6). */
const versV2: Migration = (base) => {
  base.createObjectStore(MAGASINS.playlists, { keyPath: "id" });
  const passages = base.createObjectStore(MAGASINS.passagesPlaylist, { keyPath: "id" });
  passages.createIndex(PAR_PLAYLIST, PAR_PLAYLIST);
};

/** Les migrations du jeu, une par version. */
export const MIGRATIONS: readonly Migration[] = [versV1, versV2];

/** La version du schéma du jeu. */
export const VERSION_SCHEMA = MIGRATIONS.length;

export interface OptionsOuverture {
  /** `indexedDB` par défaut ; les tests passent celle de `fake-indexeddb`. */
  fabrique?: IDBFactory;
  nom?: string;
  /** Les migrations du jeu par défaut ; la version ouverte est leur nombre. */
  migrations?: readonly Migration[];
}

/** Le résultat d'une requête IndexedDB. */
function resultat<T>(requete: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    requete.onsuccess = () => resolve(requete.result);
    requete.onerror = () => reject(requete.error);
  });
}

/** La fin d'une transaction : une écriture n'est acquise qu'une fois la transaction terminée. */
function terminee(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException("transaction annulée", "AbortError"));
  });
}

/** La façade du stockage du joueur. */
export class Stockage {
  private constructor(readonly base: IDBDatabase) {}

  /**
   * Ouvre la base et applique, dans une seule transaction, les migrations postérieures à sa version.
   * Si l'une échoue, toute la mise à jour est annulée. Une base plus récente que le jeu est refusée
   * (`VersionError`).
   */
  static ouvrir(options: OptionsOuverture = {}): Promise<Stockage> {
    const { fabrique = indexedDB, nom = NOM_BASE, migrations = MIGRATIONS } = options;
    return new Promise((resolve, reject) => {
      const requete = fabrique.open(nom, migrations.length);
      requete.onupgradeneeded = (e) => {
        const tx = requete.transaction!;
        try {
          for (let v = e.oldVersion; v < migrations.length; v++) {
            migrations[v](requete.result, tx);
          }
        } catch (erreur) {
          tx.abort();
          reject(erreur);
        }
      };
      requete.onsuccess = () => {
        const base = requete.result;
        // Un autre onglet qui monte la version : on lui cède la base.
        base.onversionchange = () => base.close();
        resolve(new Stockage(base));
      };
      requete.onerror = () => reject(requete.error);
      requete.onblocked = () => reject(new DOMException("base ouverte dans un autre onglet", "BlockedError"));
    });
  }

  get version(): number {
    return this.base.version;
  }

  fermer(): void {
    this.base.close();
  }

  private async lire<T>(magasin: string, acces: (m: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return resultat(acces(this.base.transaction(magasin).objectStore(magasin)));
  }

  private async ecrire(magasin: string, acces: (m: IDBObjectStore) => IDBRequest): Promise<void> {
    const tx = this.base.transaction(magasin, "readwrite");
    acces(tx.objectStore(magasin));
    await terminee(tx);
  }

  // Bibliothèque

  /** Ajoute un Mix, ou remplace l'entrée de même Empreinte. */
  ajouterMix(entree: EntreeBibliotheque): Promise<void> {
    return this.ecrire(MAGASINS.bibliotheque, (m) => m.put(entree));
  }

  mix(empreinte: string): Promise<EntreeBibliotheque | undefined> {
    return this.lire(MAGASINS.bibliotheque, (m) => m.get(empreinte));
  }

  /** Les entrées de la Bibliothèque, dans l'ordre des Empreintes. */
  mixes(): Promise<EntreeBibliotheque[]> {
    return this.lire(MAGASINS.bibliotheque, (m) => m.getAll());
  }

  supprimerMix(empreinte: string): Promise<void> {
    return this.ecrire(MAGASINS.bibliotheque, (m) => m.delete(empreinte));
  }

  /**
   * Remplace le Mix `ancienne` par `entree`, dans une seule transaction : son entrée, et sa place dans
   * les Playlists. Les scores restent sous leurs Empreintes de Chart.
   */
  async remplacerMix(ancienne: string, entree: EntreeBibliotheque, maintenant = Date.now()): Promise<void> {
    const tx = this.base.transaction([MAGASINS.bibliotheque, MAGASINS.playlists], "readwrite");
    const mixes = tx.objectStore(MAGASINS.bibliotheque);
    mixes.put(entree);
    if (ancienne !== entree.empreinte) {
      mixes.delete(ancienne);
      const playlists = tx.objectStore(MAGASINS.playlists);
      const toutes = playlists.getAll() as IDBRequest<Playlist[]>;
      toutes.onsuccess = () => {
        for (const p of toutes.result.filter((p) => p.mix.includes(ancienne))) {
          playlists.put({ ...p, mix: p.mix.map((m) => (m === ancienne ? entree.empreinte : m)), modifieeLe: maintenant });
        }
      };
    }
    await terminee(tx);
  }

  // Scores

  /** Ajoute le score d'une Partie finie ; un même identifiant de Partie n'est gardé qu'une fois. */
  ajouterScore(score: Score): Promise<void> {
    return this.ecrire(MAGASINS.scores, (m) => m.put(score));
  }

  /** L'historique des scores d'une Empreinte de Chart. */
  scores(empreinteChart: string): Promise<Score[]> {
    return this.lire(MAGASINS.scores, (m) => m.index(PAR_EMPREINTE_CHART).getAll(empreinteChart));
  }

  async meilleurScore(empreinteChart: string): Promise<Score | undefined> {
    return meilleur(await this.scores(empreinteChart));
  }

  tousLesScores(): Promise<Score[]> {
    return this.lire(MAGASINS.scores, (m) => m.getAll());
  }

  /**
   * Garde le score et l'Enregistrement (compressé) d'une Partie finie, puis supprime, dans la même
   * transaction, les Enregistrements que la rétention ne garde plus (`enregistrementsGardes`).
   */
  async enregistrerPartie(score: Score, donnees: Uint8Array): Promise<void> {
    const tx = this.base.transaction([MAGASINS.scores, MAGASINS.enregistrements], "readwrite");
    const scores = tx.objectStore(MAGASINS.scores);
    const enregistrements = tx.objectStore(MAGASINS.enregistrements);
    scores.put(score);
    enregistrements.put({ partie: score.partie, donnees } satisfies Enregistrement);
    // Les requêtes d'une transaction s'exécutent dans l'ordre : `tous` est lu avant `cles`.
    const tous = scores.getAll() as IDBRequest<Score[]>;
    const cles = enregistrements.getAllKeys();
    cles.onsuccess = () => {
      const gardes = enregistrementsGardes(tous.result);
      for (const cle of cles.result) {
        if (!gardes.has(cle as string)) {
          enregistrements.delete(cle);
        }
      }
    };
    await terminee(tx);
  }

  // Enregistrements

  ajouterEnregistrement(enregistrement: Enregistrement): Promise<void> {
    return this.ecrire(MAGASINS.enregistrements, (m) => m.put(enregistrement));
  }

  enregistrement(partie: string): Promise<Enregistrement | undefined> {
    return this.lire(MAGASINS.enregistrements, (m) => m.get(partie));
  }

  tousLesEnregistrements(): Promise<Enregistrement[]> {
    return this.lire(MAGASINS.enregistrements, (m) => m.getAll());
  }

  /** Les identifiants des Parties qui ont un Enregistrement. */
  async partiesEnregistrees(): Promise<string[]> {
    const cles = await this.lire(MAGASINS.enregistrements, (m) => m.getAllKeys());
    return cles as string[];
  }

  supprimerEnregistrement(partie: string): Promise<void> {
    return this.ecrire(MAGASINS.enregistrements, (m) => m.delete(partie));
  }

  // Réglages

  /** La valeur d'un réglage, ou `parDefaut` s'il n'a jamais été écrit. */
  async reglage<T>(nom: string, parDefaut: T): Promise<T> {
    const valeur = await this.lire<T | undefined>(MAGASINS.reglages, (m) => m.get(nom));
    return valeur === undefined ? parDefaut : valeur;
  }

  ecrireReglage<T>(nom: string, valeur: T): Promise<void> {
    return this.ecrire(MAGASINS.reglages, (m) => m.put(valeur, nom));
  }

  /** Les réglages écrits, par nom, dans l'ordre des noms. */
  async tousLesReglages(): Promise<[string, unknown][]> {
    const tx = this.base.transaction(MAGASINS.reglages);
    const m = tx.objectStore(MAGASINS.reglages);
    const [cles, valeurs] = await Promise.all([resultat(m.getAllKeys()), resultat(m.getAll())]);
    return cles.map((cle, i) => [cle as string, valeurs[i]]);
  }

  // Playlists

  /** Crée une Playlist de nom `nom` et de Mix `mix`, dans l'ordre. */
  async creerPlaylist(nom: string, mix: readonly string[], options: OptionsPlaylist = {}): Promise<Playlist> {
    const { id = crypto.randomUUID(), maintenant = Date.now() } = options;
    const playlist: Playlist = { id, nom, mix: [...mix], creeeLe: maintenant, modifieeLe: maintenant };
    await this.ecrire(MAGASINS.playlists, (m) => m.add(playlist));
    return playlist;
  }

  playlist(id: string): Promise<Playlist | undefined> {
    return this.lire(MAGASINS.playlists, (m) => m.get(id));
  }

  /** Les Playlists, dans l'ordre des identifiants. */
  playlists(): Promise<Playlist[]> {
    return this.lire(MAGASINS.playlists, (m) => m.getAll());
  }

  renommerPlaylist(id: string, nom: string, maintenant = Date.now()): Promise<void> {
    return this.modifierPlaylist(id, (p) => ({ ...p, nom, modifieeLe: maintenant }));
  }

  /** Remplace l'ordre des Mix de la Playlist ; `mix` doit avoir les mêmes Mix, autant de fois. */
  reordonnerPlaylist(id: string, mix: readonly string[], maintenant = Date.now()): Promise<void> {
    return this.modifierPlaylist(id, (p) => {
      if (!memesElements(p.mix, mix)) {
        throw new Error("cannot reorder the Playlist: the Mixes are not the same");
      }
      return { ...p, mix: [...mix], modifieeLe: maintenant };
    });
  }

  /** Ajoute le Mix `empreinte` à la fin de la Playlist, même s'il y figure déjà. */
  ajouterMixPlaylist(id: string, empreinte: string, maintenant = Date.now()): Promise<void> {
    return this.modifierPlaylist(id, (p) => ({ ...p, mix: [...p.mix, empreinte], modifieeLe: maintenant }));
  }

  /** Retire de la Playlist le Mix à la place `place` (à partir de 0). */
  retirerMixPlaylist(id: string, place: number, maintenant = Date.now()): Promise<void> {
    return this.modifierPlaylist(id, (p) => {
      if (!Number.isInteger(place) || place < 0 || place >= p.mix.length) {
        throw new Error(`the Playlist has no Mix at place ${place}`);
      }
      return { ...p, mix: p.mix.filter((_, i) => i !== place), modifieeLe: maintenant };
    });
  }

  /** Lit la Playlist `id` et écrit `modifier(playlist)`, dans une seule transaction. */
  private async modifierPlaylist(id: string, modifier: (p: Playlist) => Playlist): Promise<void> {
    const tx = this.base.transaction(MAGASINS.playlists, "readwrite");
    const m = tx.objectStore(MAGASINS.playlists);
    const fin = terminee(tx);
    let erreur: unknown;
    const lue = m.get(id) as IDBRequest<Playlist | undefined>;
    lue.onsuccess = () => {
      try {
        if (!lue.result) {
          throw new Error(`no Playlist with id ${id}`);
        }
        m.put(modifier(lue.result));
      } catch (e) {
        erreur = e;
        tx.abort();
      }
    };
    try {
      await fin;
    } catch (e) {
      throw erreur ?? e;
    }
  }

  /** Supprime la Playlist et ses Passages. */
  async supprimerPlaylist(id: string): Promise<void> {
    const tx = this.base.transaction([MAGASINS.playlists, MAGASINS.passagesPlaylist], "readwrite");
    tx.objectStore(MAGASINS.playlists).delete(id);
    const passages = tx.objectStore(MAGASINS.passagesPlaylist);
    const cles = passages.index(PAR_PLAYLIST).getAllKeys(id);
    cles.onsuccess = () => {
      for (const cle of cles.result) {
        passages.delete(cle);
      }
    };
    await terminee(tx);
  }

  /** Garde un Passage de Playlist ; un même identifiant n'est gardé qu'une fois. */
  enregistrerPassage(passage: PassagePlaylist): Promise<void> {
    return this.ecrire(MAGASINS.passagesPlaylist, (m) => m.put(passage));
  }

  /** Les Passages de la Playlist `playlist`, dans l'ordre des identifiants. */
  passages(playlist: string): Promise<PassagePlaylist[]> {
    return this.lire(MAGASINS.passagesPlaylist, (m) => m.index(PAR_PLAYLIST).getAll(playlist));
  }

  tousLesPassages(): Promise<PassagePlaylist[]> {
    return this.lire(MAGASINS.passagesPlaylist, (m) => m.getAll());
  }

  /** Le Passage de meilleur total de la Playlist, par Difficulté. */
  async meilleursTotaux(playlist: string): Promise<Map<string, PassagePlaylist>> {
    const parDifficulte = new Map<string, PassagePlaylist[]>();
    for (const p of await this.passages(playlist)) {
      parDifficulte.set(p.difficulte, [...(parDifficulte.get(p.difficulte) ?? []), p]);
    }
    return new Map([...parDifficulte].map(([d, groupe]) => [d, meilleurPassage(groupe)!]));
  }

  async meilleurTotal(playlist: string, difficulte: string): Promise<PassagePlaylist | undefined> {
    return (await this.meilleursTotaux(playlist)).get(difficulte);
  }

  // Sauvegarde

  /**
   * Écrit, dans une seule transaction, les scores, Enregistrements, réglages, Playlists et Passages
   * de Playlist d'une sauvegarde (PRD M16, ticket 6 ; PRD M17, ticket 6). Les réglages de la
   * sauvegarde remplacent tous ceux du profil. Les scores et les Enregistrements s'ajoutent à ceux
   * du profil, dédoublonnés par l'identifiant de Partie (un identifiant déjà là n'est pas réécrit),
   * ou les remplacent si `remplacer` ; de même pour les Playlists et les Passages, par leur
   * identifiant. La rétention (`enregistrementsGardes`) s'applique ensuite.
   */
  async restaurer(contenu: ContenuSauvegarde, remplacer: boolean): Promise<void> {
    const tx = this.base.transaction(
      [MAGASINS.scores, MAGASINS.enregistrements, MAGASINS.reglages, MAGASINS.playlists, MAGASINS.passagesPlaylist],
      "readwrite",
    );
    const scores = tx.objectStore(MAGASINS.scores);
    const enregistrements = tx.objectStore(MAGASINS.enregistrements);
    const reglages = tx.objectStore(MAGASINS.reglages);
    reglages.clear();
    for (const [nom, valeur] of contenu.reglages) {
      reglages.put(valeur, nom);
    }
    if (remplacer) {
      scores.clear();
      enregistrements.clear();
    }
    ajouterAbsents(tx.objectStore(MAGASINS.playlists), contenu.playlists, remplacer);
    ajouterAbsents(tx.objectStore(MAGASINS.passagesPlaylist), contenu.passagesPlaylist, remplacer);
    // Les requêtes d'une transaction s'exécutent dans l'ordre : chaque lecture voit les écritures
    // demandées avant elle.
    const clesScores = scores.getAllKeys();
    const clesEnregistrements = enregistrements.getAllKeys();
    clesEnregistrements.onsuccess = () => {
      const presents = new Set(clesScores.result);
      for (const s of contenu.scores) {
        if (!presents.has(s.partie)) {
          scores.put(s);
        }
      }
      const enregistres = new Set(clesEnregistrements.result);
      for (const e of contenu.enregistrements) {
        if (!enregistres.has(e.partie)) {
          enregistrements.put(e);
        }
      }
      const tous = scores.getAll() as IDBRequest<Score[]>;
      const cles = enregistrements.getAllKeys();
      cles.onsuccess = () => {
        const gardes = enregistrementsGardes(tous.result);
        for (const cle of cles.result) {
          if (!gardes.has(cle as string)) {
            enregistrements.delete(cle);
          }
        }
      };
    };
    await terminee(tx);
  }
}

/**
 * Ajoute à `magasin` les `valeurs` dont l'identifiant (`id`) n'y est pas encore, après l'avoir vidé
 * si `remplacer`.
 */
function ajouterAbsents(magasin: IDBObjectStore, valeurs: readonly { id: string }[], remplacer: boolean): void {
  if (remplacer) {
    magasin.clear();
  }
  const cles = magasin.getAllKeys();
  cles.onsuccess = () => {
    const presentes = new Set(cles.result);
    for (const v of valeurs) {
      if (!presentes.has(v.id)) {
        magasin.put(v);
      }
    }
  };
}
