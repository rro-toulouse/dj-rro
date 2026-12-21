// L'Import de trois Stems séparés (#11) : décodage à 48 kHz stéréo, contrôle des durées, Charts
// générés, Stems en Opus, puis le chemin de l'Import d'un Mix natif (`Bibliotheque.importer`), qui
// porte l'atomicité, la validation, l'Empreinte et le quota. Rien n'est écrit avant cette dernière
// étape.

import type { Bibliotheque, ResultatImport } from "../bibliotheque/bibliotheque";
import { ErreurJoueur } from "../i18n/erreurs";
import { fichierDuChart } from "../moteur/chargement";
import { LANES } from "../moteur/stems";
import type { AtelierCharts } from "./atelier-charts";
import { titreDesStems } from "./choix-stems";

const FREQUENCE = 48_000;
const DUREE_MIN = 30 * FREQUENCE;
const DUREE_MAX = 600 * FREQUENCE;
/** L'écart de durée qu'on complète par du silence : 100 ms. */
const ECART_MAX = FREQUENCE / 10;

/** Un Stem décodé, à 48 kHz. */
export interface Canaux {
  gauche: Float32Array<ArrayBuffer>;
  droite: Float32Array<ArrayBuffer>;
}

export interface OutilsImport {
  bibliotheque: Pick<Bibliotheque, "importer" | "fichiers">;
  decoder(fichier: File): Promise<Canaux>;
  /** `encoderStem` : les canaux sont transférés. */
  encoder(gauche: Float32Array<ArrayBuffer>, droite: Float32Array<ArrayBuffer>): Promise<Blob>;
  ouvrirAtelier(): Promise<Pick<AtelierCharts, "ajouterStem" | "analyser" | "fermer">>;
}

/** Décode `fichier`, quel que soit son format, rééchantillonné à 48 kHz stéréo. */
export async function decoder(fichier: File): Promise<Canaux> {
  const contexte = new OfflineAudioContext({ numberOfChannels: 2, length: 1, sampleRate: FREQUENCE });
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
    if (stems.at(-1)!.gauche.length > DUREE_MAX) throw new ErreurJoueur("erreurs.import.tropLong", { fichier: fichier.name });
  }
  const durees = stems.map((s) => s.gauche.length);
  const frames = Math.max(...durees);
  // La durée minimale est celle du Mix, Stems complétés.
  if (frames < DUREE_MIN) throw new ErreurJoueur("erreurs.import.tropCourt", { fichier: fichiers[durees.indexOf(frames)].name });
  if (frames - Math.min(...durees) > ECART_MAX) {
    throw new ErreurJoueur("erreurs.import.durees");
  }
  return stems.map((s) => ({ gauche: complete(s.gauche, frames), droite: complete(s.droite, frames) }));
}

/** Importe le Mix des trois fichiers de `fichiers`, dans l'ordre des Lanes : green, blue, red. */
export async function importerStems(fichiers: readonly File[], outils: OutilsImport): Promise<ResultatImport> {
  const stems = await decoderStems(fichiers, outils);
  const titre = titreDesStems(fichiers.map((f) => f.name));
  const source = new Map<string, Blob>([["mix.json", new Blob([JSON.stringify({ format: 1, title: titre, artist: "" })])]]);
  const atelier = await outils.ouvrirAtelier();
  try {
    // Une Lane à la fois : l'atelier reçoit une copie, l'encodeur consomme les canaux décodés.
    for (const [lane, nom] of LANES.entries()) {
      const { gauche, droite } = stems[lane];
      await atelier.ajouterStem(lane, gauche.slice(), droite.slice());
      source.set(`${nom}.opus`, await outils.encoder(gauche, droite));
    }
    const { charts } = await atelier.analyser();
    for (const [difficulte, chart] of Object.entries(charts)) {
      source.set(fichierDuChart(difficulte), new Blob([chart]));
    }
  } finally {
    atelier.fermer();
  }
  return outils.bibliotheque.importer(source);
}
