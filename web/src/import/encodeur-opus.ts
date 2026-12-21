// L'encodage d'un Stem en Opus par WebCodecs (#10), au débit des Mix livrés (ADR 0016 et 0019). Le
// PCM entre par blocs et n'est pas gardé : seuls les paquets encodés le sont. Tourne dans un Web
// Worker : `encoderStem` (encoder-stem.ts) l'y lance pour un Stem entier, et un code qui produit un
// Stem par morceaux dans son propre Worker peut s'en servir directement.

import { EcrivainOggOpus, FRAMES_PAR_PAQUET } from "./ogg-opus";

const FREQUENCE = 48_000;
const MICROSECONDES = 1_000_000;
const DUREE_PAQUET = (FRAMES_PAR_PAQUET / FREQUENCE) * MICROSECONDES;
/** Du silence après la fin : l'encodeur rend l'audio avec un retard, que ce silence pousse dehors. */
const SILENCE_FINAL = 6 * FRAMES_PAR_PAQUET;
/** Les blocs en attente d'encodage au-delà desquels `ecrire` attend. */
const FILE_MAX = 4;

const CONFIGURATION: AudioEncoderConfig = {
  codec: "opus",
  sampleRate: FREQUENCE,
  numberOfChannels: 2,
  bitrate: 128_000,
  bitrateMode: "variable",
  // La complexité par défaut dépend de l'appareil.
  opus: { format: "opus", frameDuration: DUREE_PAQUET, complexity: 10 },
};

/** Le navigateur sait-il encoder un Stem ? */
export async function encodageOpusPossible(): Promise<boolean> {
  if (typeof AudioEncoder === "undefined") {
    return false;
  }
  // Une configuration refusée lève une TypeError si le navigateur n'en connaît pas une valeur.
  return AudioEncoder.isConfigSupported(CONFIGURATION).then(
    (r) => r.supported === true,
    () => false,
  );
}

/** Le pre-skip de l'`OpusHead` que l'encodeur donne avec son premier paquet. */
function lirePreSkip(description: AllowSharedBufferSource | undefined): number {
  if (!description) {
    throw new Error("AudioEncoder gave no OpusHead");
  }
  const v = ArrayBuffer.isView(description)
    ? new DataView(description.buffer, description.byteOffset, description.byteLength)
    : new DataView(description);
  return v.getUint16(10, true);
}

/** Encode un Stem stéréo à 48 kHz, bloc par bloc : `ecrire`, puis `finir`. */
export class EncodeurOpus {
  private readonly encodeur: AudioEncoder;
  private ecrivain: EcrivainOggOpus | null = null;
  private frames = 0;
  private erreur: unknown = null;
  /** Réveille `ecrire`, quand la file avance ou que l'encodeur échoue. */
  private reveiller = () => {};

  constructor() {
    this.encodeur = new AudioEncoder({
      output: (paquet, metadonnees) => this.recevoir(paquet, metadonnees),
      error: (e) => this.echouer(e),
    });
    this.encodeur.ondequeue = () => this.reveiller();
    this.encodeur.configure(CONFIGURATION);
  }

  /** Encode la suite du Stem, une vue de même longueur par canal. Attend que la file avance. */
  async ecrire(gauche: Float32Array, droite: Float32Array): Promise<void> {
    if (gauche.length !== droite.length) {
      throw new Error("channels of different lengths");
    }
    if (gauche.length === 0) {
      return;
    }
    while (this.erreur === null && this.encodeur.encodeQueueSize >= FILE_MAX) {
      await new Promise<void>((resolve) => (this.reveiller = resolve));
    }
    this.verifier();
    const plans = new Float32Array(2 * gauche.length);
    plans.set(gauche);
    plans.set(droite, gauche.length);
    const bloc = new AudioData({
      format: "f32-planar",
      sampleRate: FREQUENCE,
      numberOfChannels: 2,
      numberOfFrames: gauche.length,
      timestamp: Math.round((this.frames / FREQUENCE) * MICROSECONDES),
      data: plans,
    });
    this.frames += gauche.length;
    this.encodeur.encode(bloc);
    bloc.close();
  }

  /** Termine le Stem et rend son fichier `.opus`, de la durée écrite, à la frame près. */
  async finir(): Promise<Blob> {
    const frames = this.frames;
    if (frames === 0) {
      throw new Error("empty Stem");
    }
    const silence = new Float32Array(SILENCE_FINAL);
    await this.ecrire(silence, silence);
    await this.encodeur.flush().catch((e: unknown) => this.echouer(e));
    this.verifier();
    this.encodeur.close();
    if (!this.ecrivain) {
      throw new Error("AudioEncoder gave no packet");
    }
    return this.ecrivain.finir(frames);
  }

  private recevoir(paquet: EncodedAudioChunk, metadonnees?: EncodedAudioChunkMetadata): void {
    try {
      this.ecrivain ??= new EcrivainOggOpus(lirePreSkip(metadonnees?.decoderConfig?.description));
      if (paquet.duration !== DUREE_PAQUET) {
        throw new Error(`Opus packet of ${paquet.duration} µs, ${DUREE_PAQUET} expected`);
      }
      const octets = new Uint8Array(paquet.byteLength);
      paquet.copyTo(octets);
      this.ecrivain.ajouter(octets);
    } catch (e) {
      this.echouer(e);
    }
  }

  private echouer(e: unknown): void {
    this.erreur ??= e;
    this.reveiller();
  }

  private verifier(): void {
    if (this.erreur !== null) {
      if (this.encodeur.state !== "closed") this.encodeur.close();
      throw this.erreur;
    }
  }
}
