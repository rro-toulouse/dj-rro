// Harnais du test CA-5 (PRD M16, ticket 3), importé dans la page par le serveur de dev : le rejeu
// d'un Enregistrement. Il n'existe que dans les tests : aucun outil de relecture.
//
// Le moteur rejoue hors ligne (OfflineAudioContext) les commandes de l'Enregistrement, à leur
// Output Clock. Elles partent par lots : le tampon des commandes en attente du moteur en tient 256,
// et la file des commandes autant. Le rendu s'arrête à chaque lot ; on y vide aussi la file des
// Engine Events, qui n'en tient que 1024. Le Judge est ensuite rejoué sur les ticks de
// l'Enregistrement (`rejouerJuge`), avec le flot d'Engine Events rendu.

import { fichiersDuMix } from "../src/jeu/mix-golden";
import * as F from "../src/moteur/format";
import { MoteurWeb } from "../src/moteur/moteur-web";
import { decoderEnregistrement } from "../src/partie/enregistrement";
import { JugePage } from "../src/partie/juge-page";
import type { EtatJuge } from "../src/partie/partie";
import { rejouerJuge } from "../src/partie/rejeu";

/** Frames rendues au plus entre deux arrêts. */
const PAS = 4096;
/** Commandes envoyées au plus par arrêt, sous la capacité de la file et du tampon d'attente. */
const LOT = 128;

export interface MixRejoue {
  /** Dossier du Mix sous /golden/, terminé par `/`. */
  mix: string;
  /** 1 à 5 : Beginner à Expert. */
  difficulte: number;
  /** Nom de la Difficulté, celui du Chart (`chart_<nom>.json`). */
  nomDifficulte: string;
}

export interface Rejeu {
  etat: EtatJuge | null;
  /** Commandes que la file a refusées. */
  refusees: number;
  /** Engine Events jetés par la file pendant le rendu. */
  evenementsJetes: number;
  /** Commandes appliquées par le moteur rejoué, sans les deux que `loadMix` envoie. */
  appliquees: number;
}

/** Rejoue l'Enregistrement `octets` (compressé) sur le Mix `m`. */
export async function rejouer(m: MixRejoue, octets: number[]): Promise<Rejeu> {
  const e = decoderEnregistrement(Uint8Array.from(octets));
  const at = (i: number) =>
    new DataView(e.commandes.buffer, e.commandes.byteOffset + i * F.MOTS_COMMANDE * 4 + 8, 8).getFloat64(0, true);
  const nCommandes = e.commandes.length / F.MOTS_COMMANDE;

  // De quoi dépasser `fin` d'un pas : suspend() n'accepte qu'un instant avant la fin.
  const frames = Math.ceil(e.fin / F.BLOC_WORKLET) * F.BLOC_WORKLET + PAS + F.BLOC_WORKLET;
  const contexte = new OfflineAudioContext({ numberOfChannels: 2, length: frames, sampleRate: 48_000 });
  const moteur = await MoteurWeb.creer("/rro_web.wasm", contexte);
  const framesMix = await moteur.loadMix(await fichiersDuMix(m.mix), m.difficulte);

  let flot = new Int32Array(F.EVENT_CAPACITY * F.MOTS_EVENT);
  let nEvenements = 0;
  const vider = () => {
    for (;;) {
      if (flot.length - nEvenements * F.MOTS_EVENT < F.EVENT_CAPACITY * F.MOTS_EVENT) {
        const plus = new Int32Array(flot.length * 2);
        plus.set(flot);
        flot = plus;
      }
      const n = moteur.viderEvenements(flot.subarray(nEvenements * F.MOTS_EVENT), F.EVENT_CAPACITY);
      nEvenements += n;
      if (n === 0) {
        return;
      }
    }
  };
  const journal = new Int32Array(F.JOURNAL_FILE_CAPACITY * F.MOTS_COMMANDE);
  let appliquees = 0;
  const viderJournal = () => {
    let n: number;
    while ((n = moteur.viderJournal(journal, F.JOURNAL_FILE_CAPACITY)) > 0) {
      appliquees += n;
    }
  };

  let suivante = 0;
  let refusees = 0;
  /** Envoie le lot des commandes à appliquer à partir de l'Output Clock `horloge` ; renvoie
   * l'Output Clock du prochain arrêt. */
  const envoyerLot = (horloge: number): number => {
    const debut = suivante;
    while (
      suivante < nCommandes &&
      at(suivante) < horloge + PAS &&
      // Toutes celles d'un même bloc partent ensemble.
      (suivante - debut < LOT || at(suivante) === at(suivante - 1))
    ) {
      suivante++;
    }
    refusees += moteur.envoyerMessages(e.commandes.subarray(debut * F.MOTS_COMMANDE, suivante * F.MOTS_COMMANDE));
    return suivante < nCommandes && at(suivante) < horloge + PAS ? at(suivante) : horloge + PAS;
  };
  const planifier = (horloge: number) => {
    if (horloge > e.fin) {
      return;
    }
    void contexte.suspend(horloge / 48_000).then(() => {
      vider();
      viderJournal();
      planifier(envoyerLot(horloge));
      return contexte.resume();
    });
  };
  planifier(envoyerLot(0));
  await contexte.startRendering();
  vider();
  viderJournal();

  const chart = await (await fetch(`/golden/${m.mix}chart_${m.nomDifficulte}.json`)).arrayBuffer();
  const juge = JugePage.creer(await JugePage.compiler("/rro_page.wasm"), new Uint8Array(chart), m.difficulte, framesMix);
  try {
    return {
      etat: rejouerJuge(e, flot, nEvenements, juge),
      refusees,
      evenementsJetes: moteur.evenementsPerdus(),
      appliquees: appliquees - 2,
    };
  } finally {
    juge.liberer();
    moteur.fermer();
  }
}
