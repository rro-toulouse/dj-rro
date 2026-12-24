// Le moteur dans la page (PRD M12, ticket 4) : un AudioContext à 48 kHz (ou l'OfflineAudioContext
// des tests du navigateur), le module WASM compilé une fois, et un AudioWorkletNode `rro-moteur` par
// Mix. Changer de Mix détruit le nœud et son instance
// WASM, puis en crée de nouveaux (pas d'échange à chaud).
//
// Le volume général (PRD M16, ticket 4) est un GainNode entre le nœud et la sortie : hors du moteur,
// il ne change ni la Partie ni l'Enregistrement.

import { envoyerOffsets, OFFSETS_NULS, type OffsetsUs } from "../calibration/offsets";
import { gainDuVolume } from "../reglages/reglages";
import processeurUrl from "../temps-reel/processeur.ts?worker&url";
import { FileSab } from "../temps-reel/file";
import { SnapshotSab } from "../temps-reel/snapshot";
import type { Enveloppes } from "../signal/enveloppe";
import { lireMix, type MessageChargement, type MessageProcesseur, preparerMix, type ReponseProcesseur } from "./chargement";
import { encodeur } from "./commandes";
import { lireSnapshot, type Snapshot } from "./etat";
import * as F from "./format";
import type { MoteurDePartie } from "../partie/partie";
import { type CiblePlatine, platineSurFile } from "../jeu/clavier";
import type { EtatPlatine } from "./commandes";

/** Latence de sortie de l'AudioContext (`baseLatency + outputLatency`), en frames. Un
 * OfflineAudioContext n'en a pas : 0, comme les tests golden de Rust. */
export function latenceEnFrames(contexte: { baseLatency?: number; outputLatency?: number; sampleRate: number }): number {
  return Math.round(((contexte.baseLatency ?? 0) + (contexte.outputLatency ?? 0)) * contexte.sampleRate);
}

/** Les files du nœud courant, côté thread principal. */
interface Files {
  noeud: AudioWorkletNode;
  commandes: FileSab;
  /** Les Turntable States des Input Devices, dans la file des commandes. */
  platine: CiblePlatine;
  evenements: FileSab;
  /** Journal des commandes appliquées, horodatées en Output Clock. */
  journal: FileSab;
  snapshot: SnapshotSab;
}

export class MoteurWeb implements MoteurDePartie, CiblePlatine {
  private files: Files | null = null;
  private readonly cmd = encodeur();
  private readonly mots = new Int32Array(F.MOTS_SNAPSHOT);
  /** Offsets de calibration, envoyés à chaque Mix chargé : nuls tant que `setOffsets` n'a pas
   * donné ceux des réglages. */
  private offsets: OffsetsUs = { ...OFFSETS_NULS };
  /** Le volume général, entre le nœud du Mix et la sortie. */
  private readonly volume: GainNode;

  private constructor(
    readonly contexte: BaseAudioContext,
    private readonly module: WebAssembly.Module,
  ) {
    this.volume = new GainNode(contexte);
    this.volume.connect(contexte.destination);
  }

  /** Compile `rro_web.wasm` et charge le module du worklet dans `contexte`, par défaut un
   * AudioContext à 48 kHz. */
  static async creer(
    urlWasm: string,
    contexte: BaseAudioContext = new AudioContext({ sampleRate: 48_000, latencyHint: "interactive" }),
  ): Promise<MoteurWeb> {
    const [module] = await Promise.all([
      fetch(urlWasm)
        .then((r) => r.arrayBuffer())
        .then((octets) => WebAssembly.compile(octets)),
      contexte.audioWorklet.addModule(processeurUrl),
    ]);
    return new MoteurWeb(contexte, module);
  }

  /** Les enveloppes des Stems du Mix chargé ; `null` avant le premier chargement. */
  enveloppes: Enveloppes | null = null;

  /**
   * Lit et décode un Mix sans toucher à celui qui joue ; {@link chargerMix} le prend ensuite.
   */
  lireMix(fichiers: Map<string, Blob>, difficulte: number): Promise<MessageChargement> {
    return lireMix(fichiers, difficulte, (octets) => this.contexte.decodeAudioData(octets));
  }

  /**
   * Charge le Mix dont `fichiers` donne les fichiers, par chemin relatif à son dossier, avec le
   * Chart de `difficulte` (0 : sans Chart). Renvoie sa durée en frames ; l'erreur du moteur est
   * levée en `Error`.
   */
  async loadMix(fichiers: Map<string, Blob>, difficulte = 0): Promise<number> {
    this.fermer();
    return this.chargerMix(await this.lireMix(fichiers, difficulte));
  }

  /** Charge un Mix déjà lu par {@link lireMix}, à la place du précédent ; ses tampons partent au worklet. */
  async chargerMix(lu: MessageChargement): Promise<number> {
    this.fermer();
    const { message, transfert, enveloppes } = preparerMix(lu);
    const frames = message.audios.find((a) => a.slot === F.SLOT_GREEN)?.frames ?? 0;
    const sabs = {
      commandes: FileSab.creer(F.INBOX_CAPACITY, F.MOTS_COMMANDE),
      evenements: FileSab.creer(F.EVENT_CAPACITY, F.MOTS_EVENT),
      journal: FileSab.creer(F.JOURNAL_FILE_CAPACITY, F.MOTS_COMMANDE),
      snapshot: SnapshotSab.creer(F.MOTS_SNAPSHOT),
    };
    const noeud = new AudioWorkletNode(this.contexte, "rro-moteur", {
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { module: this.module, sabs },
    });
    const reponse = await MoteurWeb.demander(noeud, { type: "charger", message }, transfert);
    if (reponse.type === "erreur") {
      MoteurWeb.detruire(noeud);
      throw new Error(reponse.texte);
    }
    noeud.connect(this.volume);
    const commandes = new FileSab(sabs.commandes, F.INBOX_CAPACITY, F.MOTS_COMMANDE);
    this.files = {
      noeud,
      commandes,
      platine: platineSurFile(commandes),
      evenements: new FileSab(sabs.evenements, F.EVENT_CAPACITY, F.MOTS_EVENT),
      journal: new FileSab(sabs.journal, F.JOURNAL_FILE_CAPACITY, F.MOTS_COMMANDE),
      snapshot: new SnapshotSab(sabs.snapshot, F.MOTS_SNAPSHOT),
    };
    envoyerOffsets(this.files.commandes, this.offsets);
    this.envoyerLatence();
    this.enveloppes = enveloppes;
    return frames;
  }

  /** Lance la lecture ; démarre l'AudioContext s'il attend un geste de l'utilisateur. */
  async play(): Promise<void> {
    if (this.contexte instanceof AudioContext) {
      await this.contexte.resume();
    }
    // La latence de sortie n'est connue qu'une fois l'AudioContext démarré.
    this.envoyerLatence();
    this.envoyer(this.cmd.play(0));
  }

  pause(): void {
    this.envoyer(this.cmd.pause(0));
  }

  /** Song Position visée, en frames. */
  seek(frames: number): void {
    this.envoyer(this.cmd.seek(0, frames));
  }

  /** Active ou coupe l'Euphoria : commande du Judge (ADR 0008). */
  euphoria(active: boolean): void {
    this.envoyer(this.cmd.euphoria(0, active));
  }

  /** Déclenche le Rewind : commande du Judge (ADR 0008). */
  rewind(): void {
    this.envoyer(this.cmd.rewind(0));
  }

  /** Consommateur de la file des Engine Events : copie au plus `max` messages (4 mots chacun) vers
   * `dest` ; renvoie leur nombre. Un seul consommateur : la Partie. */
  viderEvenements(dest: Int32Array, max: number): number {
    return this.files?.evenements.vider(dest, 0, max) ?? 0;
  }

  /** Engine Events jetés par la file du SAB, pleine. Ceux du moteur sont dans le snapshot. */
  evenementsPerdus(): number {
    return this.files?.evenements.perdus() ?? 0;
  }

  /** Consommateur du journal des commandes appliquées : copie au plus `max` commandes (8 mots
   * chacune, `at` = Output Clock du bloc qui l'a appliquée) vers `dest` ; renvoie leur nombre. */
  viderJournal(dest: Int32Array, max: number): number {
    return this.files?.journal.vider(dest, 0, max) ?? 0;
  }

  /** Entrées du journal jetées par sa file, pleine. */
  journalPerdus(): number {
    return this.files?.journal.perdus() ?? 0;
  }

  /** Offsets de calibration, en µs : envoyés au Mix courant (commande SetOffsets) et aux suivants. */
  setOffsets(offsets: OffsetsUs): void {
    this.offsets = { audioUs: offsets.audioUs, videoUs: offsets.videoUs };
    if (this.files) {
      envoyerOffsets(this.files.commandes, this.offsets);
    }
  }

  /** Le volume général, de 0 à 100 %, pour ce Mix et les suivants. */
  setVolume(volume: number): void {
    this.volume.gain.value = gainDuVolume(volume);
  }

  /** Envoie le Turntable State d'un Input Device, appliqué au prochain bloc audio (`at` = 0). */
  input(etat: EtatPlatine): void {
    this.files?.platine.input(etat);
  }

  /** Envoie un Turntable State dont seul le Crossfader, dans [−1 ; +1], est réglé. */
  crossfader(position: number): void {
    this.envoyer(this.cmd.input(0, { buttons: 0, platterSpeed: 0, crossfader: position, effectsDial: 0 }));
  }

  /** Met les messages `mots` (8 mots chacun) dans la file des commandes ; renvoie le nombre de
   * messages refusés, file pleine. */
  envoyerMessages(mots: Int32Array): number {
    let refuses = 0;
    for (let debut = 0; debut < mots.length; debut += F.MOTS_COMMANDE) {
      if (!this.files?.commandes.ecrire(mots, debut)) {
        refuses++;
      }
    }
    return refuses;
  }

  /** Taille de la mémoire du WASM du Mix courant, en octets. */
  async memoireWasm(): Promise<number> {
    if (!this.files) {
      throw new Error("no Mix loaded");
    }
    const reponse = await MoteurWeb.demander(this.files.noeud, { type: "memoire" });
    if (reponse.type !== "memoire") {
      throw new Error(`unexpected response: ${reponse.type}`);
    }
    return reponse.octets;
  }

  /** Le dernier snapshot publié, ou `null` sans Mix, avant la première publication ou pendant une
   * écriture du worklet. */
  snapshot(): Snapshot | null {
    const snapshot = this.files?.snapshot;
    return snapshot && !snapshot.vierge() && snapshot.lire(this.mots) ? lireSnapshot(this.mots) : null;
  }

  /** Détruit le nœud du Mix courant et son instance WASM. */
  fermer(): void {
    if (this.files) {
      MoteurWeb.detruire(this.files.noeud);
      this.files = null;
    }
  }

  private envoyerLatence(): void {
    this.envoyer(this.cmd.latenceSortie(0, latenceEnFrames(this.contexte)));
  }

  /** `false` si la file des commandes est pleine. */
  private envoyer(message: Int32Array): boolean {
    return this.files?.commandes.ecrire(message, 0) ?? false;
  }

  /** Envoie `message` au processeur et attend sa réponse. */
  private static demander(
    noeud: AudioWorkletNode,
    message: MessageProcesseur,
    transfert: Transferable[] = [],
  ): Promise<ReponseProcesseur> {
    return new Promise((resolve) => {
      noeud.port.onmessage = (e: MessageEvent<ReponseProcesseur>) => resolve(e.data);
      noeud.port.postMessage(message, transfert);
    });
  }

  private static detruire(noeud: AudioWorkletNode): void {
    const arreter: MessageProcesseur = { type: "arreter" };
    noeud.port.postMessage(arreter);
    noeud.port.close();
    noeud.disconnect();
  }
}
