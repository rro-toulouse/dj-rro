// L'Import de trois Stems séparés (#11, #12). La préparation : décodage à 48 kHz stéréo, contrôle des
// durées, Charts générés, Stems en Opus. Le joueur vérifie ensuite le titre, l'artiste et le BPM ;
// l'ajout prend le chemin de l'Import d'un Mix natif (`Bibliotheque.importer`), qui porte
// l'atomicité, la validation, l'Empreinte et le quota. Rien n'est écrit avant l'ajout.

import type { Bibliotheque, ResultatImport } from "../bibliotheque/bibliotheque";
import { ErreurJoueur } from "../i18n/erreurs";
import { fichierDuChart } from "../moteur/chargement";
import { LANES, NOMS_DES_STEMS } from "../moteur/stems";
import { ErreurPage } from "../partie/juge-page";
import type { AtelierCharts } from "./atelier-charts";
import { titreDesStems } from "./choix-stems";
import type { Charts } from "./generateur-charts";
import { lireTags, type Tags } from "./id3";
import type { Extrait } from "./metronome";

const FREQUENCE = 48_000;
/** Les bornes d'un Mix importé, en secondes. */
export const DUREE_MIN = 30;
export const DUREE_MAX = 600;
/** L'écart de durée qu'on complète par du silence : 100 ms. */
const ECART_MAX = FREQUENCE / 10;
/** La durée de l'extrait écouté à la vérification. */
const EXTRAIT = 12 * FREQUENCE;
/** Le BPM proposé quand aucun n'est détecté. */
const BPM_PAR_DEFAUT = 120;

/** Un Stem décodé, à 48 kHz. */
export interface Canaux {
  gauche: Float32Array<ArrayBuffer>;
  droite: Float32Array<ArrayBuffer>;
}

export interface OutilsImport {
  bibliotheque: Pick<Bibliotheque, "importer" | "fichiers" | "remplacer">;
  decoder(fichier: File): Promise<Canaux>;
  /** `encoderStem` : les canaux sont transférés. */
  encoder(gauche: Float32Array<ArrayBuffer>, droite: Float32Array<ArrayBuffer>): Promise<Blob>;
  ouvrirAtelier(): Promise<Pick<AtelierCharts, "ajouterStem" | "analyser" | "changerBpm" | "fermer">>;
  /** Les tags du fichier ; ceux d'ID3 par défaut. */
  tags?(fichier: File): Promise<Tags>;
}

/** Un Import, ou une régénération des Charts, prêt à être vérifié, puis ajouté ou annulé. */
export interface ImportPrepare {
  /** Proposés d'après les tags, sinon les noms des fichiers. */
  readonly titre: string;
  readonly artiste: string;
  readonly bpm: number;
  readonly tempoInstable: boolean;
  /** Aucun tempo détecté : le BPM proposé est arbitraire. */
  readonly tempoIntrouvable: boolean;
  /** `ajouter` remplace un Mix de la Bibliothèque (#13). */
  readonly remplacement: boolean;
  readonly extrait: Extrait;
  /** Un Chart, pour sa Beat Grid. */
  readonly chart: string;
  /** Régénère les Charts. */
  changerBpm(bpm: number): Promise<void>;
  ajouter(titre: string, artiste: string): Promise<ResultatImport>;
  annuler(): void;
}

/** Décode `fichier`, quel que soit son format, rééchantillonné en stéréo à `frequence`, 48 kHz par défaut. */
export async function decoder(fichier: File, frequence = FREQUENCE): Promise<Canaux> {
  const contexte = new OfflineAudioContext({ numberOfChannels: 2, length: 1, sampleRate: frequence });
  const audio = await contexte.decodeAudioData(await fichier.arrayBuffer());
  const gauche = audio.getChannelData(0);
  // Un fichier mono : les deux canaux sont les mêmes, mais transférés séparément.
  const droite = audio.numberOfChannels > 1 ? audio.getChannelData(1) : gauche.slice();
  return { gauche, droite };
}

/** `canal` complété par du silence jusqu'à `frames`. */
function complete(canal: Float32Array<ArrayBuffer>, frames: number): Float32Array<ArrayBuffer> {
  if (canal.length === frames) return canal;
  const long = new Float32Array(frames);
  long.set(canal);
  return long;
}

/** Les trois Stems décodés, de la même durée. Lève une `ErreurJoueur` sur un fichier illisible ou une
 * durée refusée. */
async function decoderStems(fichiers: readonly File[], outils: OutilsImport): Promise<Canaux[]> {
  const stems: Canaux[] = [];
  for (const fichier of fichiers) {
    try {
      stems.push(await outils.decoder(fichier));
    } catch (e) {
      throw new ErreurJoueur("erreurs.import.illisible", { fichier: fichier.name, detail: e instanceof Error ? e.message : String(e) });
    }
    // Refusé dès ce fichier, avant de décoder les suivants.
    if (stems.at(-1)!.gauche.length > DUREE_MAX * FREQUENCE) throw new ErreurJoueur("erreurs.import.tropLong", { fichier: fichier.name });
  }
  const durees = stems.map((s) => s.gauche.length);
  const frames = Math.max(...durees);
  // La durée minimale est celle du Mix, Stems complétés.
  if (frames < DUREE_MIN * FREQUENCE) throw new ErreurJoueur("erreurs.import.tropCourt", { fichier: fichiers[durees.indexOf(frames)].name });
  if (frames - Math.min(...durees) > ECART_MAX) {
    throw new ErreurJoueur("erreurs.import.durees");
  }
  return stems.map((s) => ({ gauche: complete(s.gauche, frames), droite: complete(s.droite, frames) }));
}

/** Les tags des trois fichiers : pour chaque champ, le premier qui le porte. */
async function tagsDes(fichiers: readonly File[], outils: OutilsImport): Promise<Tags> {
  const tags: Tags = {};
  for (const fichier of fichiers) {
    const { titre, artiste } = await (outils.tags ?? lireTags)(fichier);
    tags.titre ??= titre;
    tags.artiste ??= artiste;
  }
  return tags;
}

/** Ajoute le passage de `canal` qui commence à `debut` à `mixage`. */
function meler(mixage: Float32Array, canal: Float32Array, debut: number): void {
  for (let i = 0; i < mixage.length; i++) mixage[i] += canal[debut + i];
}

/** Ce que l'atelier tire des trois Stems d'un Mix. */
interface Analyse {
  readonly bpm: number;
  readonly tempoInstable: boolean;
  readonly tempoIntrouvable: boolean;
  readonly extrait: Extrait;
  readonly charts: Charts;
  changerBpm(bpm: number): Promise<void>;
  fermer(): void;
}

/** Analyse les Stems ; `apres` reçoit les canaux de chaque Lane, une fois l'atelier servi. */
async function analyser(
  stems: Canaux[],
  outils: OutilsImport,
  apres: (nom: string, canaux: Canaux) => Promise<void> = async () => {},
): Promise<Analyse> {
  // Au quart du Mix : passée l'introduction.
  const debut = Math.floor(stems[0].gauche.length / 4);
  const extrait: Extrait = { debut: debut / FREQUENCE, gauche: new Float32Array(EXTRAIT), droite: new Float32Array(EXTRAIT) };
  const atelier = await outils.ouvrirAtelier();
  let resultat: { bpm: number; tempoInstable: boolean; charts: Charts };
  let tempoIntrouvable = false;
  try {
    // Une Lane à la fois : l'atelier reçoit une copie, `apres` peut consommer les canaux.
    for (const [lane, nom] of LANES.entries()) {
      const { gauche, droite } = stems[lane];
      meler(extrait.gauche, gauche, debut);
      meler(extrait.droite, droite, debut);
      await atelier.ajouterStem(lane, gauche.slice(), droite.slice());
      await apres(nom, stems[lane]);
    }
    try {
      resultat = await atelier.analyser();
    } catch (e) {
      if (!(e instanceof ErreurPage && e.code === "TempoIntrouvable")) throw e;
      tempoIntrouvable = true;
      resultat = await atelier.analyser(BPM_PAR_DEFAUT);
    }
  } catch (e) {
    atelier.fermer();
    throw e;
  }
  return {
    get bpm() {
      return resultat.bpm;
    },
    get tempoInstable() {
      return resultat.tempoInstable;
    },
    tempoIntrouvable,
    extrait,
    get charts() {
      return resultat.charts;
    },
    changerBpm: async (bpm) => {
      resultat = await atelier.changerBpm(bpm);
    },
    fermer: () => atelier.fermer(),
  };
}

/** L'écran de vérification d'une analyse ; `installer` reçoit les fichiers des Charts et mix.json. */
function aVerifier(
  analyse: Analyse,
  titre: string,
  artiste: string,
  meta: Record<string, unknown>,
  installer: (nouveaux: Map<string, Blob>) => Promise<ResultatImport>,
  remplacement: boolean,
): ImportPrepare {
  return {
    titre,
    artiste,
    remplacement,
    get bpm() {
      return analyse.bpm;
    },
    get tempoInstable() {
      return analyse.tempoInstable;
    },
    tempoIntrouvable: analyse.tempoIntrouvable,
    extrait: analyse.extrait,
    get chart() {
      return analyse.charts.easy;
    },
    changerBpm: (bpm) => analyse.changerBpm(bpm),
    ajouter: async (titre, artiste) => {
      analyse.fermer();
      const nouveaux = new Map([["mix.json", new Blob([JSON.stringify({ ...meta, format: 1, title: titre, artist: artiste })])]]);
      for (const [difficulte, chart] of Object.entries(analyse.charts)) {
        nouveaux.set(fichierDuChart(difficulte), new Blob([chart]));
      }
      return installer(nouveaux);
    },
    annuler: () => analyse.fermer(),
  };
}

/** Prépare l'Import du Mix des trois fichiers de `fichiers`, dans l'ordre des Lanes : green, blue, red. */
export async function preparerImport(fichiers: readonly File[], outils: OutilsImport): Promise<ImportPrepare> {
  const stems = await decoderStems(fichiers, outils);
  const tags = await tagsDes(fichiers, outils);
  return preparerLanes(stems, tags.titre ?? titreDesStems(fichiers.map((f) => f.name)), tags.artiste ?? "", outils);
}

/**
 * Prépare l'Import du Mix des Stems décodés `stems`, dans l'ordre des Lanes, de la même durée ; leurs
 * canaux sont consommés. `morceau` est le SHA-256 du morceau dont ils sont séparés (#14).
 */
export async function preparerLanes(
  stems: Canaux[],
  titre: string,
  artiste: string,
  outils: OutilsImport,
  morceau?: string,
): Promise<ImportPrepare> {
  const audio = new Map<string, Blob>();
  const analyse = await analyser(stems, outils, async (nom, { gauche, droite }) => {
    audio.set(`${nom}.opus`, await outils.encoder(gauche, droite));
  });
  return aVerifier(
    analyse,
    titre,
    artiste,
    {},
    (nouveaux) => outils.bibliotheque.importer(new Map([...audio, ...nouveaux]), { morceau }),
    false,
  );
}

/** Le BPM du premier Marker de tempo du Chart, ou `undefined`. */
function bpmDuChart(chart: string): number | undefined {
  const { markers } = JSON.parse(chart) as { markers: { type: string; beat_us?: number }[] };
  const beat = markers.find((m) => m.type === "tempo")?.beat_us;
  return beat ? 60e6 / beat : undefined;
}

/**
 * Prépare la régénération des Charts du Mix importé `empreinte` (#13), à partir de ses Stems gardés,
 * au BPM de ses Charts. L'ajout remplace le Mix ; ses autres fichiers restent à l'octet près.
 */
export async function preparerRegeneration(empreinte: string, outils: OutilsImport): Promise<ImportPrepare> {
  const fichiers = await outils.bibliotheque.fichiers(empreinte);
  const stems: Canaux[] = [];
  for (let lane = 0; lane < LANES.length; lane++) {
    const nom = NOMS_DES_STEMS.find((s) => s.lane === lane && fichiers.has(s.chemin))!.chemin;
    stems.push(await outils.decoder(new File([fichiers.get(nom)!], nom)));
  }
  const analyse = await analyser(stems, outils);
  const chart = [...fichiers].find(([nom]) => nom.startsWith("chart_"))?.[1];
  const actuel = chart && bpmDuChart(await chart.text());
  // Un BPM détecté et jamais corrigé redonne les mêmes Charts.
  if (actuel && Math.abs(actuel - analyse.bpm) > 0.01) {
    await analyse.changerBpm(actuel).catch(() => {});
  }
  const meta = JSON.parse(await fichiers.get("mix.json")!.text()) as { title?: string; artist?: string };
  const gardes = [...fichiers].filter(([nom]) => !nom.startsWith("chart_"));
  return aVerifier(
    analyse,
    meta.title ?? "",
    meta.artist ?? "",
    meta,
    (nouveaux) => outils.bibliotheque.remplacer(empreinte, new Map([...gardes, ...nouveaux])),
    true,
  );
}
