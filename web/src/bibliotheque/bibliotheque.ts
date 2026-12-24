// Les Mix importés (PRD M16, ticket 2 ; ADR 0017 amendé) : leurs fichiers dans l'OPFS, sous
// `mixes/<empreinte>/`, et leur entrée dans la Bibliothèque d'IndexedDB (src/sauvegarde/stockage.ts).
//
// Atomicité : un import écrit dans `import/<uuid>/`, valide, calcule l'Empreinte, déplace le dossier
// vers `mixes/<empreinte>/`, puis ajoute l'entrée. Un Mix n'existe que par son entrée : interrompu à
// n'importe quelle étape, l'import ne laisse que des dossiers que le nettoyage du démarrage supprime.
// Le déplacement est une copie suivie d'une suppression : FileSystemHandle.move() n'est pas partout.
//
// Les Mix livrés (PRD M17, ticket 3) passent par le même chemin : leur `mix.json` et leurs Charts
// viennent des fichiers du jeu, leur audio de l'origine du contenu ; l'Empreinte calculée doit être
// celle du manifeste. Leur entrée porte `origine: "livre"`. Les supprimer ne vide que ce cache : le
// manifeste les liste toujours, et ils se retéléchargent.

import type { MixLivre } from "../distribution/manifeste";
import { ErreurAffichable, ErreurJoueur } from "../i18n/erreurs";
import { Stockage, type EntreeBibliotheque } from "../sauvegarde/stockage";
import { stemDuFichier } from "../moteur/stems";
import { dureeDesFrames, dureeDuStem } from "./duree";
import { calculerEmpreintes, type Empreintes } from "./empreintes";
import { exigerNavigateur } from "./navigateur";
import { fichiersDuMix } from "./sources";
import { validerMix, type MixValide } from "./validation";

const IMPORT = "import";
const MIXES = "mixes";

/** Les étapes d'un import, pour injecter des fautes dans les tests. */
export type Etape = "ecrit" | "valide" | "deplace" | "remplace";

/** La part de `navigator.storage` dont l'import se sert. */
export interface StockageNavigateur {
  persisted(): Promise<boolean>;
  persist(): Promise<boolean>;
  estimate(): Promise<{ quota?: number; usage?: number }>;
}

export interface OptionsBibliotheque {
  /** La racine de l'OPFS : `navigator.storage.getDirectory()`. */
  opfs: FileSystemDirectoryHandle;
  stockage: Pick<Stockage, "ajouterMix" | "mix" | "mixes" | "remplacerMix" | "supprimerMix">;
  /** La validation par rro_page.wasm (validation.ts). */
  valider: (fichiers: Map<string, Blob>) => Promise<MixValide>;
  /** `navigator.storage` par défaut. */
  navigateur?: StockageNavigateur;
  uuid?: () => string;
  maintenant?: () => number;
  /** Appelé après chaque étape d'un import ; une erreur l'interrompt là. */
  apres?: (etape: Etape) => Promise<void> | void;
  /** Le `fetch` des Mix livrés ; celui du navigateur par défaut. */
  telecharger?: (url: string) => Promise<Response>;
  /** Lève une erreur si le navigateur ne peut pas garder ou jouer un Mix (navigateur.ts) ; n'exige rien par défaut. */
  exiger?: () => void;
}

/** D'où viennent les fichiers d'un Mix livré, chaque base terminée par `/`. */
export interface OriginesLivre {
  /** Les fichiers du jeu : `<jeu><slug>/mix.json` et les Charts. */
  jeu: string;
  /** L'origine du contenu (`lireConfiguration()`) : `<contenu><empreinte>/<audio>`. */
  contenu: string;
}

/** La progression d'un téléchargement, en octets d'audio reçus sur le total du manifeste. */
export type Progression = (recus: number, total: number) => void;

export interface ResultatImport {
  entree: EntreeBibliotheque;
  /** Le Mix était déjà dans la Bibliothèque : seuls son titre et son artiste ont changé. */
  doublon: boolean;
  /** Le stockage est persistant (`navigator.storage.persist()`) : sinon, le navigateur peut l'effacer. */
  persistant: boolean;
}

/** Le titre et l'artiste d'un Mix, saisis par le joueur. */
export interface Noms {
  titre: string;
  artiste: string;
}

/** Ce qu'un Mix à importer propose à la saisie. */
export interface ExamenMix extends Noms {
  /** Le Mix est déjà dans la Bibliothèque : ce sont les noms qu'elle lui donne. */
  deja: boolean;
}

const MO = 1024 * 1024;
/** Des octets en Mo, au dixième. */
const enMo = (octets: number) => Math.round((octets / MO) * 10) / 10;

/** L'import a dépassé le quota du navigateur : il est annulé. */
export class ErreurQuota extends ErreurAffichable {
  constructor(
    /** La taille du Mix, en octets. */
    readonly necessaire: number,
    /** L'espace libre après l'annulation, en octets. */
    readonly libre: number,
  ) {
    super("erreurs.quota", { necessaire: enMo(necessaire), libre: enMo(libre) });
    this.name = "ErreurQuota";
  }
}

const absent = (e: unknown) => e instanceof DOMException && e.name === "NotFoundError";

/** Supprime l'entrée `nom` de `dossier`, si elle existe. */
async function supprimer(dossier: FileSystemDirectoryHandle, nom: string): Promise<void> {
  try {
    await dossier.removeEntry(nom, { recursive: true });
  } catch (e) {
    if (!absent(e)) throw e;
  }
}

/** Les fichiers sous `dossier`, par chemin relatif. */
async function lire(dossier: FileSystemDirectoryHandle, prefixe = "", fichiers = new Map<string, Blob>()): Promise<Map<string, Blob>> {
  for await (const entree of dossier.values()) {
    if (entree.kind === "file") {
      fichiers.set(prefixe + entree.name, await (entree as FileSystemFileHandle).getFile());
    } else {
      await lire(entree as FileSystemDirectoryHandle, `${prefixe}${entree.name}/`, fichiers);
    }
  }
  return fichiers;
}

/** Écrit `fichiers`, par chemin relatif, sous `dossier`. */
async function ecrire(dossier: FileSystemDirectoryHandle, fichiers: Map<string, Blob>): Promise<void> {
  for (const [chemin, blob] of fichiers) {
    const noms = chemin.split("/");
    let parent = dossier;
    for (const nom of noms.slice(0, -1)) {
      parent = await parent.getDirectoryHandle(nom, { create: true });
    }
    const flux = await (await parent.getFileHandle(noms.at(-1)!, { create: true })).createWritable();
    try {
      await flux.write(blob);
      await flux.close();
    } catch (e) {
      await flux.abort().catch(() => {});
      throw e;
    }
  }
}

export class Bibliotheque {
  private readonly opfs: FileSystemDirectoryHandle;
  private readonly stockage: OptionsBibliotheque["stockage"];
  private readonly valider: OptionsBibliotheque["valider"];
  private readonly navigateur: StockageNavigateur;
  private readonly uuid: () => string;
  private readonly maintenant: () => number;
  private readonly apres: NonNullable<OptionsBibliotheque["apres"]>;
  private readonly telecharger: NonNullable<OptionsBibliotheque["telecharger"]>;
  private readonly exiger: () => void;

  /** La Bibliothèque du navigateur : l'OPFS, la base IndexedDB (celle d'`options`, ou ouverte ici) et la
   * validation par `module` (rro_page.wasm). */
  static async ouvrir(module: Promise<WebAssembly.Module>, options: Partial<OptionsBibliotheque> = {}): Promise<Bibliotheque> {
    const [stockage, opfs] = await Promise.all([options.stockage ?? Stockage.ouvrir(), navigator.storage.getDirectory()]);
    return new Bibliotheque({ opfs, stockage, valider: async (f) => validerMix(await module, f), exiger: exigerNavigateur, ...options });
  }

  constructor(options: OptionsBibliotheque) {
    this.opfs = options.opfs;
    this.stockage = options.stockage;
    this.valider = options.valider;
    this.navigateur = options.navigateur ?? navigator.storage;
    this.uuid = options.uuid ?? (() => crypto.randomUUID());
    this.maintenant = options.maintenant ?? Date.now;
    this.apres = options.apres ?? (() => {});
    this.telecharger = options.telecharger ?? ((url) => fetch(url));
    this.exiger = options.exiger ?? (() => {});
  }

  /**
   * Valide le Mix de `source` sans rien écrire, et propose son titre et son artiste : ceux de la
   * Bibliothèque s'il y est déjà, sinon ceux de mix.json, avec `nom` (le dossier) à défaut de titre.
   */
  async examiner(source: Map<string, Blob>, nom: string): Promise<ExamenMix> {
    this.exiger();
    const fichiers = fichiersDuMix(source);
    const { empreinte } = await calculerEmpreintes(fichiers);
    const mix = await this.valider(fichiers);
    const ancienne = await this.stockage.mix(empreinte);
    return ancienne
      ? { titre: ancienne.titre, artiste: ancienne.artiste, deja: true }
      : { titre: mix.titre || nom, artiste: mix.artiste, deja: false };
  }

  /**
   * Importe le Mix de `source` (les fichiers d'un dossier, par chemin) : voir l'en-tête du module. Un Mix
   * refusé lève une `Error` lisible, un quota dépassé une `ErreurQuota` ; rien ne reste dans les deux cas.
   */
  async importer(source: Map<string, Blob>, options: { morceau?: string; noms?: Noms } = {}): Promise<ResultatImport> {
    this.exiger();
    const fichiers = fichiersDuMix(source);
    const persistant = await this.persister();
    return this.installer(fichiers, persistant, (mix, empreintes) => ({
      empreinte: empreintes.empreinte,
      titre: options.noms?.titre ?? mix.titre,
      artiste: options.noms?.artiste ?? mix.artiste,
      licence: mix.licence,
      charts: mix.difficultes.map((difficulte) => ({ difficulte, empreinteChart: empreintes.charts[difficulte] })),
      duree: dureeDesFrames(mix.frames),
      importeLe: this.maintenant(),
      ...(options.morceau && { morceau: options.morceau }),
    }));
  }

  /**
   * Remplace le Mix importé `empreinte` par celui de `source`, aux Charts régénérés (#13) : le
   * nouveau est écrit à côté de l'ancien, puis l'entrée et les Playlists changent en une transaction.
   * Interrompu, le remplacement laisse l'ancien Mix ou le nouveau, entier ; le nettoyage du démarrage
   * supprime l'autre dossier.
   */
  async remplacer(empreinte: string, source: Map<string, Blob>): Promise<ResultatImport> {
    this.exiger();
    const ancienne = await this.stockage.mix(empreinte);
    if (!ancienne || ancienne.origine === "livre") {
      throw new Error(`no imported Mix ${empreinte}`);
    }
    const persistant = await this.persister();
    const resultat = await this.installer(
      fichiersDuMix(source),
      persistant,
      (mix, empreintes) => ({
        empreinte: empreintes.empreinte,
        titre: mix.titre,
        artiste: mix.artiste,
        licence: mix.licence,
        charts: mix.difficultes.map((difficulte) => ({ difficulte, empreinteChart: empreintes.charts[difficulte] })),
      duree: dureeDesFrames(mix.frames),
        importeLe: ancienne.importeLe,
        ...(ancienne.morceau && { morceau: ancienne.morceau }),
      }),
      undefined,
      async (nouvelle) => {
        await this.stockage.remplacerMix(empreinte, nouvelle);
        await this.apres("remplace");
      },
    );
    if (resultat.entree.empreinte !== empreinte) {
      await supprimer(await this.opfs.getDirectoryHandle(MIXES, { create: true }), empreinte);
    }
    return { ...resultat, doublon: false };
  }

  /**
   * Télécharge le Mix livré `livre` et l'installe par le chemin de l'Import : voir l'en-tête du
   * module. Un Mix déjà en cache n'est pas retéléchargé. Un audio ou un Chart dont l'Empreinte diffère
   * du manifeste refuse le Mix (`Error` lisible), un quota dépassé lève une `ErreurQuota` ; rien ne
   * reste dans les deux cas.
   */
  async telechargerLivre(livre: MixLivre, origines: OriginesLivre, progression: Progression = () => {}): Promise<ResultatImport> {
    this.exiger();
    const persistant = await this.persister();
    const deja = await this.stockage.mix(livre.empreinte);
    if (deja) {
      return { entree: deja, doublon: true, persistant };
    }
    const source = new Map<string, Blob>();
    const dossier = `${origines.jeu}${livre.slug}/`;
    for (const chemin of ["mix.json", ...livre.charts.map((c) => `chart_${c.difficulte}.json`)]) {
      source.set(chemin, await this.recevoir(livre, `${dossier}${chemin}`));
    }
    let recus = 0;
    progression(recus, livre.taille);
    for (const chemin of livre.audio) {
      const blob = await this.recevoir(livre, `${origines.contenu}${livre.empreinte}/${chemin}`, (n) => {
        recus += n;
        progression(recus, livre.taille);
      });
      source.set(chemin, blob);
    }
    return this.installer(
      fichiersDuMix(source),
      persistant,
      () => ({
        empreinte: livre.empreinte,
        titre: livre.titre,
        artiste: livre.artiste,
        licence: { ...livre.licence },
        charts: livre.charts.map((c) => ({ ...c })),
        duree: livre.duree,
        importeLe: this.maintenant(),
        origine: "livre",
      }),
      (empreintes) => {
        if (!memesEmpreintes(livre, empreintes)) {
          throw new ErreurJoueur("erreurs.livre.empreinte", { titre: livre.titre });
        }
      },
    );
  }

  /** Le stockage est-il persistant ? Le demande sinon. */
  private async persister(): Promise<boolean> {
    return (await this.navigateur.persisted()) || (await this.navigateur.persist());
  }

  /** Le fichier `url` d'un Mix livré ; `recu` est appelé à chaque morceau reçu, avec sa taille. */
  private async recevoir(livre: MixLivre, url: string, recu: (octets: number) => void = () => {}): Promise<Blob> {
    let r: Response;
    try {
      r = await this.telecharger(url);
    } catch (e) {
      throw new ErreurJoueur("erreurs.livre.reseau", { titre: livre.titre, url, detail: e instanceof Error ? e.message : String(e) });
    }
    if (!r.ok) {
      throw new ErreurJoueur("erreurs.livre.http", { titre: livre.titre, url, statut: r.status });
    }
    if (!r.body) {
      const blob = await r.blob();
      recu(blob.size);
      return blob;
    }
    const morceaux: Uint8Array<ArrayBuffer>[] = [];
    const lecteur = r.body.getReader();
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      morceaux.push(value as Uint8Array<ArrayBuffer>);
      recu(value.length);
    }
    return new Blob(morceaux);
  }

  /**
   * Le chemin commun de l'Import et des Mix livrés : `fichiers` sont écrits dans `import/<uuid>/`,
   * leurs Empreintes calculées (`controler` peut alors refuser le Mix en levant une erreur), puis ils
   * sont validés et `entree` en tire l'entrée du Mix. Le dossier est ensuite déplacé dans `mixes/<empreinte>/`, puis l'entrée ajoutée.
   * Un Mix déjà dans la Bibliothèque garde son entrée, avec le titre et l'artiste de la nouvelle.
   */
  private async installer(
    fichiers: Map<string, Blob>,
    persistant: boolean,
    entree: (mix: MixValide, empreintes: Empreintes) => EntreeBibliotheque,
    controler: (empreintes: Empreintes) => void = () => {},
    publier: (entree: EntreeBibliotheque) => Promise<void> = (e) => this.stockage.ajouterMix(e),
  ): Promise<ResultatImport> {
    const imports = await this.opfs.getDirectoryHandle(IMPORT, { create: true });
    const id = this.uuid();
    const mixes = await this.opfs.getDirectoryHandle(MIXES, { create: true });
    let empreinte: string | undefined;
    try {
      const dossier = await imports.getDirectoryHandle(id, { create: true });
      await ecrire(dossier, fichiers);
      await this.apres("ecrit");
      const copies = await lire(dossier);
      const empreintes = await calculerEmpreintes(copies);
      controler(empreintes);
      const mix = await this.valider(copies);
      await this.apres("valide");
      const nouvelle = entree(mix, empreintes);
      empreinte = nouvelle.empreinte;
      const ancienne = await this.stockage.mix(empreinte);
      if (ancienne) {
        await supprimer(imports, id);
        const gardee = { ...ancienne, titre: nouvelle.titre, artiste: nouvelle.artiste, licence: nouvelle.licence, duree: nouvelle.duree, ...(nouvelle.morceau && { morceau: nouvelle.morceau }) };
        await publier(gardee);
        return { entree: gardee, doublon: true, persistant };
      }
      // Un dossier de même nom sans entrée est le reste d'un import interrompu.
      await supprimer(mixes, empreinte);
      await ecrire(await mixes.getDirectoryHandle(empreinte, { create: true }), copies);
      await supprimer(imports, id);
      await this.apres("deplace");
      await publier(nouvelle);
      return { entree: nouvelle, doublon: false, persistant };
    } catch (e) {
      if (e instanceof DOMException && e.name === "QuotaExceededError") {
        await supprimer(imports, id);
        if (empreinte && !(await this.stockage.mix(empreinte))) {
          await supprimer(mixes, empreinte);
        }
        const { quota = 0, usage = 0 } = await this.navigateur.estimate();
        const taille = [...fichiers.values()].reduce((n, b) => n + b.size, 0);
        throw new ErreurQuota(taille, Math.max(0, quota - usage));
      }
      // Une autre erreur (Mix refusé) : rien ne reste de l'import. Une interruption réelle (onglet
      // fermé) n'arrive pas ici : c'est le nettoyage du démarrage qui s'en charge.
      await supprimer(imports, id).catch(() => {});
      throw e;
    }
  }

  /**
   * Restaure un Mix d'une sauvegarde (PRD M16, ticket 6) : son entrée est gardée telle quelle, date
   * d'import comprise. Comme un import, les fichiers passent par `import/<uuid>/` et la validation ;
   * ils doivent aussi redonner l'Empreinte et les Empreintes de Chart de l'entrée. Un Mix déjà dans
   * la Bibliothèque n'est pas touché. Lève une `Error` lisible si le Mix est refusé : rien ne reste.
   */
  async restaurer(entree: EntreeBibliotheque, source: Map<string, Blob>): Promise<void> {
    if (await this.stockage.mix(entree.empreinte)) {
      return;
    }
    this.exiger();
    const fichiers = fichiersDuMix(source);
    const imports = await this.opfs.getDirectoryHandle(IMPORT, { create: true });
    const id = this.uuid();
    const mixes = await this.opfs.getDirectoryHandle(MIXES, { create: true });
    try {
      const dossier = await imports.getDirectoryHandle(id, { create: true });
      await ecrire(dossier, fichiers);
      const copies = await lire(dossier);
      const empreintes = await calculerEmpreintes(copies);
      if (
        empreintes.empreinte !== entree.empreinte ||
        entree.charts.some((c) => empreintes.charts[c.difficulte] !== c.empreinteChart)
      ) {
        throw new ErreurJoueur("erreurs.sauvegarde.restauration");
      }
      const { frames } = await this.valider(copies);
      await supprimer(mixes, entree.empreinte);
      await ecrire(await mixes.getDirectoryHandle(entree.empreinte, { create: true }), copies);
      await supprimer(imports, id);
      await this.stockage.ajouterMix({ ...entree, duree: dureeDesFrames(frames) });
    } catch (e) {
      await supprimer(imports, id).catch(() => {});
      if (!(await this.stockage.mix(entree.empreinte))) {
        await supprimer(mixes, entree.empreinte).catch(() => {});
      }
      throw e;
    }
  }

  /**
   * Le nettoyage du démarrage : supprime `import/`, les dossiers de `mixes/` sans entrée et les
   * entrées sans dossier. Renvoie les entrées de Mix importés supprimées, dont le joueur est averti.
   */
  async nettoyer(): Promise<EntreeBibliotheque[]> {
    await supprimer(this.opfs, IMPORT);
    const mixes = await this.opfs.getDirectoryHandle(MIXES, { create: true });
    const dossiers = new Set<string>();
    for await (const entree of mixes.values()) {
      dossiers.add(entree.name);
    }
    const entrees = await this.stockage.mixes();
    const connues = new Set(entrees.map((e) => e.empreinte));
    for (const nom of dossiers) {
      if (!connues.has(nom)) {
        await supprimer(mixes, nom);
      }
    }
    const disparus: EntreeBibliotheque[] = [];
    for (const entree of entrees) {
      if (!dossiers.has(entree.empreinte)) {
        await this.stockage.supprimerMix(entree.empreinte);
        // Un Mix livré reste listé par le manifeste : il se retéléchargera.
        if (entree.origine === "livre") continue;
        disparus.push(entree);
      }
    }
    return disparus;
  }

  /**
   * Donne leur durée aux Mix qui n'en ont pas, importés avant qu'elle soit gardée : elle se lit dans
   * un de leurs Stems. Un Mix illisible reste sans durée. Renvoie le nombre de Mix complétés.
   */
  async completerDurees(): Promise<number> {
    let completes = 0;
    for (const { empreinte, duree } of await this.stockage.mixes()) {
      if (duree !== undefined) continue;
      try {
        const stem = [...(await this.fichiers(empreinte))].find(([chemin]) => stemDuFichier(chemin) !== undefined);
        const lue = stem ? await dureeDuStem(stem[1]) : null;
        // Relue : le Mix a pu être supprimé ou renommé entre-temps.
        const entree = await this.stockage.mix(empreinte);
        if (lue !== null && entree) {
          await this.stockage.ajouterMix({ ...entree, duree: lue });
          completes++;
        }
      } catch {
        // Ses fichiers manquent : le nettoyage du démarrage s'en charge.
      }
    }
    return completes;
  }

  /**
   * Retire le Mix `empreinte` de la Bibliothèque : son entrée, puis ses fichiers. Pour un Mix livré,
   * c'est vider son cache : le manifeste le liste toujours. Ses scores restent,
   * sous ses Empreintes de Chart : ils reviennent s'il est réimporté. Interrompue entre les deux, la
   * suppression laisse un dossier sans entrée, que le nettoyage du démarrage supprime.
   */
  async supprimer(empreinte: string): Promise<void> {
    await this.stockage.supprimerMix(empreinte);
    await supprimer(await this.opfs.getDirectoryHandle(MIXES, { create: true }), empreinte);
  }

  /** Les fichiers du Mix importé `empreinte`, par chemin relatif, pour `lireMix`. */
  async fichiers(empreinte: string): Promise<Map<string, Blob>> {
    const mixes = await this.opfs.getDirectoryHandle(MIXES);
    return lire(await mixes.getDirectoryHandle(empreinte));
  }
}

/** Les Empreintes calculées sont-elles celles du Mix livré, Charts compris ? */
function memesEmpreintes(livre: MixLivre, empreintes: Empreintes): boolean {
  return (
    empreintes.empreinte === livre.empreinte &&
    Object.keys(empreintes.charts).length === livre.charts.length &&
    livre.charts.every((c) => empreintes.charts[c.difficulte] === c.empreinteChart)
  );
}
