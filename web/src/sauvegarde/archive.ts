// L'export et l'import de la sauvegarde en zip (PRD M16, ticket 6 ; PRD M17, ticket 6 ; ADR 0017
// amendé), par fflate.
//
// Le zip, une section par magasin d'IndexedDB, sauf les Playlists et leurs Passages, réunis :
// - `sauvegarde.json` : `{ "jeu": "dj-rro", "version": <version du schéma> }` ;
// - `scores.json` : les scores ;
// - `enregistrements/<partie>` : les octets de chaque Enregistrement, déjà compressés ;
// - `reglages.json` : les réglages écrits, par nom ;
// - `playlists.json` (depuis la v2) : `{ "playlists": [...], "passages": [...] }`, les Playlists et
//   les Passages de Playlist ;
// - au choix, `bibliotheque.json` (les entrées des Mix importés) et `mixes/<empreinte>/…` (leurs
//   fichiers). Les Mix livrés n'y sont pas (PRD M17, ticket 3) : leur audio se retélécharge.
//
// À l'import, la sauvegarde est chargée dans une base temporaire à sa version, puis montée à celle
// du jeu par les migrations de stockage.ts : une sauvegarde ancienne passe par les mêmes migrations
// qu'un profil. Une sauvegarde plus récente que le jeu est refusée. Une section qui n'est pas un
// magasin à la version de la sauvegarde est ignorée, avec un message : `playlists.json` dans une
// sauvegarde v1, par exemple.

import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import type { Bibliotheque } from "../bibliotheque/bibliotheque";
import { ErreurJoueur, texteErreur } from "../i18n/erreurs";
import { t } from "../i18n/i18n.svelte";
import { texteAvis, unAvis } from "../jeu/avis";
import {
  MAGASINS,
  MIGRATIONS,
  NOM_BASE,
  Stockage,
  type ContenuSauvegarde,
  type EntreeBibliotheque,
  type Migration,
} from "./stockage";

const SAUVEGARDE = "sauvegarde.json";
const MIXES = "mixes/";
const ENREGISTREMENTS = `${MAGASINS.enregistrements}/`;
const PLAYLISTS = `${MAGASINS.playlists}.json`;
/** Les magasins rangés dans `playlists.json`, par clé de la section. */
const SECTION_PLAYLISTS: Readonly<Record<string, string>> = {
  [MAGASINS.playlists]: "playlists",
  [MAGASINS.passagesPlaylist]: "passages",
};
/** Les fichiers déjà compressés, gardés tels quels dans le zip. */
const COMPRESSES = /\.(flac|opus|wav)$/i;

/** Un Mix d'une sauvegarde : son entrée et ses fichiers, par chemin relatif au Mix. */
export interface MixSauvegarde {
  entree: EntreeBibliotheque;
  fichiers: Map<string, Blob>;
}

/** Une sauvegarde lue, montée à la version du jeu. */
export interface SauvegardeLue extends ContenuSauvegarde {
  /** La version du schéma de la sauvegarde, avant les migrations. */
  version: number;
  /** `null` : la sauvegarde ne porte pas les Mix. */
  mixes: MixSauvegarde[] | null;
  /** Ce que le joueur doit savoir : les sections ignorées. */
  messages: string[];
}

/** Fusion : la sauvegarde s'ajoute au profil. Remplacer : elle prend sa place. */
export type ModeImport = "fusion" | "remplacer";

export interface OptionsLecture {
  /** `indexedDB` par défaut ; les tests passent celle de `fake-indexeddb`. */
  fabrique?: IDBFactory;
  /** Les migrations du jeu par défaut. */
  migrations?: readonly Migration[];
}

const json = (valeur: unknown) => strToU8(JSON.stringify(valeur));

/** Le zip de la sauvegarde de `stockage` ; avec les Mix importés, sans les Mix livrés, si `bibliotheque` est donnée. */
export async function exporterSauvegarde(
  stockage: Stockage,
  bibliotheque: Pick<Bibliotheque, "fichiers"> | null,
): Promise<Uint8Array> {
  const [scores, enregistrements, reglages, playlists, passages] = await Promise.all([
    stockage.tousLesScores(),
    stockage.tousLesEnregistrements(),
    stockage.tousLesReglages(),
    stockage.playlists(),
    stockage.tousLesPassages(),
  ]);
  const zip: Zippable = {
    [SAUVEGARDE]: json({ jeu: "dj-rro", version: stockage.version }),
    [`${MAGASINS.scores}.json`]: json(scores),
    [`${MAGASINS.reglages}.json`]: json(Object.fromEntries(reglages)),
    [PLAYLISTS]: json({ playlists, passages }),
  };
  for (const e of enregistrements) {
    zip[ENREGISTREMENTS + e.partie] = [e.donnees, { level: 0 }];
  }
  if (bibliotheque) {
    // L'audio d'un Mix livré se retélécharge : seuls ses scores et ses Enregistrements partent.
    const mixes = (await stockage.mixes()).filter((m) => m.origine !== "livre");
    zip[`${MAGASINS.bibliotheque}.json`] = json(mixes);
    for (const { empreinte } of mixes) {
      for (const [chemin, blob] of await bibliotheque.fichiers(empreinte)) {
        const octets = new Uint8Array(await blob.arrayBuffer());
        zip[`${MIXES}${empreinte}/${chemin}`] = COMPRESSES.test(chemin) ? [octets, { level: 0 }] : octets;
      }
    }
  }
  return zipSync(zip);
}

/** La section d'un chemin du zip : le fichier de la racine, ou le dossier, avec sa barre. */
const section = (chemin: string) => (chemin.includes("/") ? chemin.slice(0, chemin.indexOf("/") + 1) : chemin);

function lireJson(fichiers: Record<string, Uint8Array>, nom: string): unknown {
  try {
    return JSON.parse(strFromU8(fichiers[nom]));
  } catch {
    throw new ErreurJoueur("erreurs.sauvegarde.sectionIllisible", { section: nom });
  }
}

/** La fin d'une requête IndexedDB. */
const fini = (requete: IDBRequest | IDBOpenDBRequest) =>
  new Promise<void>((resolve, reject) => {
    requete.onsuccess = () => resolve();
    requete.onerror = () => reject(requete.error);
  });

/**
 * Lit le zip d'une sauvegarde et la monte à la version du jeu. Lève une `Error` lisible si ce n'est
 * pas une sauvegarde, si elle est plus récente que le jeu ou si une section est illisible.
 */
export async function lireSauvegarde(zip: Uint8Array, options: OptionsLecture = {}): Promise<SauvegardeLue> {
  const { fabrique = indexedDB, migrations = MIGRATIONS } = options;
  let fichiers: Record<string, Uint8Array>;
  try {
    fichiers = unzipSync(zip);
  } catch (e) {
    throw new ErreurJoueur("erreurs.sauvegarde.pasUnZip", { detail: e instanceof Error ? e.message : String(e) });
  }
  if (!(SAUVEGARDE in fichiers)) {
    throw new ErreurJoueur("erreurs.sauvegarde.pasUneSauvegarde", { fichier: SAUVEGARDE });
  }
  const { version } = (lireJson(fichiers, SAUVEGARDE) ?? {}) as { version?: unknown };
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw new ErreurJoueur("erreurs.sauvegarde.versionInvalide", { fichier: SAUVEGARDE });
  }
  if (version > migrations.length) {
    throw new ErreurJoueur("erreurs.sauvegarde.tropRecente", { version, max: migrations.length });
  }

  const nom = `${NOM_BASE}-sauvegarde-${crypto.randomUUID()}`;
  try {
    // La sauvegarde, à sa version.
    const ancienne = await Stockage.ouvrir({ fabrique, nom, migrations: migrations.slice(0, version) });
    const magasins = [...ancienne.base.objectStoreNames];
    const connues = new Set([SAUVEGARDE, MIXES]);
    try {
      for (const magasin of magasins) {
        connues.add(magasin === MAGASINS.enregistrements ? ENREGISTREMENTS : magasin in SECTION_PLAYLISTS ? PLAYLISTS : `${magasin}.json`);
        await charger(ancienne.base, magasin, fichiers);
      }
    } finally {
      ancienne.fermer();
    }
    const inconnues = [...new Set(Object.keys(fichiers).map(section))].filter((s) => !connues.has(s)).sort();

    // Montée à la version du jeu.
    const stockage = await Stockage.ouvrir({ fabrique, nom, migrations });
    try {
      const [scores, enregistrements, reglages, entrees, playlists, passagesPlaylist] = await Promise.all([
        stockage.tousLesScores(),
        stockage.tousLesEnregistrements(),
        stockage.tousLesReglages(),
        stockage.mixes(),
        stockage.playlists(),
        stockage.tousLesPassages(),
      ]);
      const avecMixes = `${MAGASINS.bibliotheque}.json` in fichiers;
      return {
        version,
        scores,
        enregistrements,
        reglages,
        playlists,
        passagesPlaylist,
        mixes: avecMixes ? entrees.map((entree) => ({ entree, fichiers: fichiersDuMix(fichiers, entree.empreinte) })) : null,
        messages: inconnues.map((s) => `Section inconnue ignorée : « ${s} ».`),
      };
    } finally {
      stockage.fermer();
    }
  } finally {
    await fini(fabrique.deleteDatabase(nom)).catch(() => {});
  }
}

/** Écrit la section du magasin `magasin` dans la base temporaire. */
async function charger(base: IDBDatabase, magasin: string, fichiers: Record<string, Uint8Array>): Promise<void> {
  const tx = base.transaction(magasin, "readwrite");
  const store = tx.objectStore(magasin);
  const termine = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException("transaction annulée", "AbortError"));
  });
  try {
    if (magasin === MAGASINS.enregistrements) {
      for (const [chemin, donnees] of Object.entries(fichiers)) {
        if (chemin.startsWith(ENREGISTREMENTS) && chemin.length > ENREGISTREMENTS.length) {
          store.put({ partie: chemin.slice(ENREGISTREMENTS.length), donnees });
        }
      }
    } else if (magasin in SECTION_PLAYLISTS) {
      if (PLAYLISTS in fichiers) {
        const section = lireJson(fichiers, PLAYLISTS) as Record<string, unknown> | null;
        const valeurs = typeof section === "object" && section !== null ? section[SECTION_PLAYLISTS[magasin]] : undefined;
        if (!Array.isArray(valeurs)) {
          throw new ErreurJoueur("erreurs.sauvegarde.sectionIllisible", { section: PLAYLISTS });
        }
        for (const v of valeurs) {
          store.put(v);
        }
      }
    } else if (`${magasin}.json` in fichiers) {
      const nom = `${magasin}.json`;
      const valeur = lireJson(fichiers, nom);
      if (store.keyPath !== null) {
        if (!Array.isArray(valeur)) {
          throw new ErreurJoueur("erreurs.sauvegarde.sectionIllisible", { section: nom });
        }
        for (const v of valeur) {
          store.put(v);
        }
      } else {
        if (typeof valeur !== "object" || valeur === null || Array.isArray(valeur)) {
          throw new ErreurJoueur("erreurs.sauvegarde.sectionIllisible", { section: nom });
        }
        for (const [cle, v] of Object.entries(valeur)) {
          store.put(v, cle);
        }
      }
    }
  } catch (e) {
    tx.abort();
    await termine.catch(() => {});
    throw e instanceof DOMException ? new ErreurJoueur("erreurs.sauvegarde.sectionIllisible", { section: magasin }) : e;
  }
  await termine;
}

/** Les fichiers du Mix `empreinte` dans le zip, par chemin relatif au Mix. */
function fichiersDuMix(fichiers: Record<string, Uint8Array>, empreinte: string): Map<string, Blob> {
  const prefixe = `${MIXES}${empreinte}/`;
  return new Map(
    Object.entries(fichiers)
      .filter(([chemin]) => chemin.startsWith(prefixe) && !chemin.endsWith("/"))
      .map(([chemin, octets]) => [chemin.slice(prefixe.length), new Blob([octets as Uint8Array<ArrayBuffer>])]),
  );
}

/** Le profil n'a ni score, ni Enregistrement, ni réglage, ni Mix, ni Playlist. */
export async function profilVierge(stockage: Stockage): Promise<boolean> {
  const tailles = await Promise.all([
    stockage.tousLesScores(),
    stockage.partiesEnregistrees(),
    stockage.tousLesReglages(),
    stockage.mixes(),
    stockage.playlists(),
  ]);
  return tailles.every((t) => t.length === 0);
}

/**
 * Écrit la sauvegarde `lue` dans le profil (voir `Stockage.restaurer`). Les Mix de la sauvegarde
 * dont l'Empreinte manque sont restaurés dans la Bibliothèque. « Remplacer tout » retire aussi les
 * Mix du profil absents de la sauvegarde, si elle porte les Mix ; sinon la Bibliothèque reste.
 * Renvoie un message par Mix non restauré.
 */
export async function appliquerSauvegarde(
  stockage: Stockage,
  bibliotheque: Pick<Bibliotheque, "restaurer" | "nettoyer"> | null,
  lue: SauvegardeLue,
  mode: ModeImport,
): Promise<string[]> {
  const remplacer = mode === "remplacer";
  await stockage.restaurer(lue, remplacer);
  const messages: string[] = [];
  if (lue.mixes === null) {
    return messages;
  }
  if (!bibliotheque) {
    return lue.mixes.length > 0 ? [t("erreurs.sauvegarde.bibliothequeIndisponible")] : [];
  }
  if (remplacer) {
    const gardees = new Map(lue.mixes.map((m) => [m.entree.empreinte, m.entree]));
    for (const { empreinte } of await stockage.mixes()) {
      const entree = gardees.get(empreinte);
      await (entree ? stockage.ajouterMix(entree) : stockage.supprimerMix(empreinte));
    }
  }
  for (const { entree, fichiers } of lue.mixes) {
    try {
      await bibliotheque.restaurer(entree, fichiers);
    } catch (e) {
      const titre = entree.titre || entree.empreinte.slice(0, 8);
      messages.push(texteErreur(new ErreurJoueur("erreurs.sauvegarde.mixNonRestaure", { titre, cause: e })));
    }
  }
  if (remplacer) {
    // Les dossiers des Mix retirés n'ont plus d'entrée : le nettoyage les supprime.
    for (const e of await bibliotheque.nettoyer()) {
      messages.push(texteAvis(unAvis("bibliotheque.avis.disparu", { titre: e.titre || e.empreinte.slice(0, 8) })));
    }
  }
  return messages;
}
