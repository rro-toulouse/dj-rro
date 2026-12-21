// L'Extrait (ADR 0021) : vingt secondes du Mix choisi dans la Bibliothèque, en boucle, les trois Stems
// joués ensemble. Chaque Stem passe par son AnalyserNode : c'est lui qui anime son onde du Signal.
//
// `vouloir` se rappelle à chaque frame sans coût : rien ne se passe tant que le Mix voulu ne change
// pas. Le Mix quitté s'éteint tout de suite ; le nouveau ne se décode qu'une fois le défilement posé.
// L'Extrait a son propre AudioContext, suspendu pendant une Partie : le moteur n'en sait rien.

import { LANES, stemDuFichier } from "../moteur/stems";
import { gainDuVolume } from "../reglages/reglages";
import { decouperOpus, dureeOpus } from "./decoupe";

export const FREQUENCE = 48_000;
/** La durée d'un Extrait. */
const DUREE = 20 * FREQUENCE;
/** L'Extrait commence au tiers du Mix : passé l'introduction. */
const DEPART = 1 / 3;
/** Le fondu aux deux bouts de la boucle. */
const FONDU = 0.35 * FREQUENCE;
/** Le temps passé sur un Mix avant son Extrait, en ms : défiler vite ne décode rien. */
export const POSE = 350;
/** L'extinction du Mix quitté, en secondes. */
const EXTINCTION = 0.12;
const ECHANTILLONS = 2048;

/** Le début de l'Extrait d'un Mix de `frames` frames. */
export function departExtrait(frames: number): number {
  return frames <= DUREE ? 0 : Math.min(Math.floor(frames * DEPART), frames - DUREE);
}

/** Un canal de l'Extrait : `source` à partir de `debut`, avec un fondu aux deux bouts. */
export function canalExtrait(source: Float32Array, debut: number, longueur: number): Float32Array<ArrayBuffer> {
  const canal = new Float32Array(longueur);
  canal.set(source.subarray(Math.max(0, debut), Math.max(0, debut) + longueur));
  const fondu = Math.min(FONDU, longueur / 2);
  for (let i = 0; i < fondu; i++) {
    canal[i] *= i / fondu;
    canal[longueur - 1 - i] *= i / fondu;
  }
  return canal;
}

/** Décode l'Extrait de chaque Stem de `fichiers`, dans l'ordre des Lanes. */
export async function decoderExtrait(contexte: BaseAudioContext, fichiers: Map<string, Blob>): Promise<AudioBuffer[]> {
  const stems: (Blob | undefined)[] = LANES.map(() => undefined);
  for (const [chemin, blob] of fichiers) {
    const stem = stemDuFichier(chemin);
    if (stem) stems[stem.lane] = blob;
  }
  return Promise.all(
    stems.map(async (blob) => {
      if (!blob) throw new Error("missing Stem");
      const octets = new Uint8Array(await blob.arrayBuffer());
      const frames = dureeOpus(octets);
      const passage = frames === null ? null : decouperOpus(octets, departExtrait(frames), DUREE);
      const audio = await contexte.decodeAudioData((passage?.octets ?? octets).buffer as ArrayBuffer);
      // Le décodeur coupe le début d'un passage à sa façon : sa fin seule est exacte.
      const total = frames ?? audio.length;
      const debut = departExtrait(total) - ((passage?.fin ?? audio.length) - audio.length);
      const longueur = Math.min(DUREE, total);
      const extrait = new AudioBuffer({ numberOfChannels: audio.numberOfChannels, length: longueur, sampleRate: audio.sampleRate });
      for (let c = 0; c < audio.numberOfChannels; c++) {
        extrait.copyToChannel(canalExtrait(audio.getChannelData(c), debut, longueur), c);
      }
      return extrait;
    }),
  );
}

/** Ce que le jeu donne au lecteur. */
export interface OptionsLecteur {
  /** Les fichiers du Mix `empreinte`, dans l'OPFS. */
  fichiers(empreinte: string): Promise<Map<string, Blob>>;
  contexte?: () => AudioContext;
  decoder?: typeof decoderExtrait;
}

export class LecteurExtrait {
  private voulu: string | null = null;
  /** L'Empreinte du Mix dont l'Extrait joue. */
  joue: string | null = null;
  private minuterie: ReturnType<typeof setTimeout> | undefined;
  private actif = false;
  private contexte: AudioContext | null = null;
  private sortie: GainNode | null = null;
  private analyseurs: AnalyserNode[] = [];
  private lecture: { gain: GainNode; sources: AudioBufferSourceNode[] } | null = null;
  private volume = 100;
  private readonly echantillons = LANES.map(() => new Float32Array(ECHANTILLONS));

  constructor(private readonly options: OptionsLecteur) {}

  /** Le joueur a fait un geste : le navigateur permet le son. */
  activer(): void {
    if (!this.actif) {
      this.actif = true;
      this.programmer();
    }
  }

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.sortie) {
      this.sortie.gain.value = gainDuVolume(volume);
    }
  }

  /** Le Mix dont on veut l'Extrait ; `null` : le silence. */
  vouloir(empreinte: string | null): void {
    if (empreinte !== this.voulu) {
      this.voulu = empreinte;
      this.eteindre();
      this.programmer();
    }
  }

  /** Les derniers échantillons de chaque Stem ; du silence sans Extrait. */
  lire(): readonly Float32Array[] {
    for (let i = 0; i < this.echantillons.length; i++) {
      if (this.joue === null) {
        this.echantillons[i].fill(0);
      } else {
        this.analyseurs[i].getFloatTimeDomainData(this.echantillons[i] as Float32Array<ArrayBuffer>);
      }
    }
    return this.echantillons;
  }

  private programmer(): void {
    clearTimeout(this.minuterie);
    if (!this.actif) {
      return;
    }
    const empreinte = this.voulu;
    this.minuterie = setTimeout(() => {
      if (empreinte === null) {
        // La sortie son est rendue : une Partie ouvre la sienne.
        void this.contexte?.suspend();
      } else {
        this.jouer(empreinte).catch((e: unknown) => console.warn("preview not played", e));
      }
    }, POSE);
  }

  private async jouer(empreinte: string): Promise<void> {
    const contexte = this.ouvrir();
    const stems = await (this.options.decoder ?? decoderExtrait)(contexte, await this.options.fichiers(empreinte));
    // Le joueur est passé à un autre Mix pendant le décodage.
    if (this.voulu !== empreinte) {
      return;
    }
    await contexte.resume();
    if (this.voulu !== empreinte) {
      return;
    }
    const gain = new GainNode(contexte);
    gain.connect(this.sortie!);
    const depart = contexte.currentTime + 0.05;
    const sources = stems.map((buffer, i) => {
      const source = new AudioBufferSourceNode(contexte, { buffer, loop: true });
      // L'analyseur est avant le volume : les ondes bougent même son coupé.
      source.connect(this.analyseurs[i]);
      source.connect(gain);
      source.start(depart);
      return source;
    });
    this.lecture = { gain, sources };
    this.joue = empreinte;
  }

  private ouvrir(): AudioContext {
    if (!this.contexte) {
      const contexte = this.options.contexte?.() ?? new AudioContext({ sampleRate: FREQUENCE });
      this.contexte = contexte;
      this.sortie = new GainNode(contexte, { gain: gainDuVolume(this.volume) });
      this.sortie.connect(contexte.destination);
      this.analyseurs = LANES.map(() => new AnalyserNode(contexte, { fftSize: ECHANTILLONS, smoothingTimeConstant: 0 }));
    }
    return this.contexte;
  }

  private eteindre(): void {
    const { lecture, contexte } = this;
    this.lecture = null;
    this.joue = null;
    if (lecture && contexte) {
      const t = contexte.currentTime;
      lecture.gain.gain.setValueAtTime(1, t);
      lecture.gain.gain.linearRampToValueAtTime(0, t + EXTINCTION);
      for (const [i, s] of lecture.sources.entries()) {
        s.disconnect(this.analyseurs[i]);
        s.stop(t + EXTINCTION);
      }
    }
  }
}
