// Harnais du test du journal des commandes appliquées (PRD M16, #288), importé dans la page par le
// serveur de dev : le moteur tourne dans le vrai AudioWorklet, et le journal revient par sa file.

import { fichiersDuMix } from "../src/jeu/mix-golden";
import { type Commande, lireCommande, type Snapshot } from "../src/moteur/etat";
import * as F from "../src/moteur/format";
import { MoteurWeb } from "../src/moteur/moteur-web";

const MIX = "mixes/sinus-3-lanes/";
const ETAT = { buttons: 0b101, platterSpeed: 0.5, crossfader: -0.75, effectsDial: 0.25 };

export interface Releve {
  /** Output Clock du snapshot lu juste avant d'envoyer l'Input. */
  avant: number;
  /** Les commandes du journal, dans l'ordre. */
  journal: Commande[];
  /** Le snapshot lu à la fin. */
  snapshot: Snapshot;
  perdues: number;
}

function vider(moteur: MoteurWeb, journal: Commande[]): void {
  const mots = new Int32Array(F.JOURNAL_FILE_CAPACITY * F.MOTS_COMMANDE);
  const n = moteur.viderJournal(mots, F.JOURNAL_FILE_CAPACITY);
  for (let i = 0; i < n; i++) {
    journal.push(lireCommande(mots, i * F.MOTS_COMMANDE));
  }
}

function snapshot(moteur: MoteurWeb): Snapshot {
  const snap = moteur.snapshot();
  if (snap === null) {
    throw new Error("snapshot illisible");
  }
  return snap;
}

/** OfflineAudioContext : Play au chargement, rendu arrêté à `suspendu` frames (multiple de 128),
 * un Input à `at` = 0 envoyé là, puis 0,1 s de plus. */
export async function journalHorsLigne(suspendu: number): Promise<Releve> {
  const contexte = new OfflineAudioContext({ numberOfChannels: 2, length: suspendu + 4_800, sampleRate: 48_000 });
  const moteur = await MoteurWeb.creer("/rro_web.wasm", contexte);
  await moteur.loadMix(await fichiersDuMix(MIX), 0);
  await moteur.play();
  let avant = -1;
  void contexte.suspend(suspendu / 48_000).then(() => {
    avant = snapshot(moteur).outputClock;
    moteur.input(ETAT);
    return contexte.resume();
  });
  await contexte.startRendering();
  const journal: Commande[] = [];
  vider(moteur, journal);
  const releve = { avant, journal, snapshot: snapshot(moteur), perdues: moteur.journalPerdus() };
  moteur.fermer();
  return releve;
}

/** 0,2 s d'Output Clock, en frames. */
const DUREE = 9_600;

/** Le premier snapshot dont l'Output Clock atteint `horloge`. Sur une machine chargée, le rendu peut tarder à
 * démarrer, et une lecture tomber pendant une publication : elle est alors à refaire. */
async function snapshotA(moteur: MoteurWeb, horloge: number): Promise<Snapshot> {
  const limite = performance.now() + 20_000;
  while (performance.now() < limite) {
    const snap = moteur.snapshot();
    if (snap !== null && snap.outputClock >= horloge) {
      return snap;
    }
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`Output Clock ${horloge} jamais atteinte`);
}

/** AudioContext temps réel : Play, 0,2 s de jeu, un Input à `at` = 0, puis 0,2 s encore. */
export async function journalTempsReel(): Promise<Releve> {
  const moteur = await MoteurWeb.creer("/rro_web.wasm");
  await moteur.loadMix(await fichiersDuMix(MIX), 0);
  await moteur.play();
  const journal: Commande[] = [];
  const avant = (await snapshotA(moteur, DUREE)).outputClock;
  vider(moteur, journal);
  moteur.input(ETAT);
  const fin = await snapshotA(moteur, avant + DUREE);
  vider(moteur, journal);
  const releve = { avant, journal, snapshot: fin, perdues: moteur.journalPerdus() };
  moteur.fermer();
  await (moteur.contexte as AudioContext).close();
  return releve;
}
