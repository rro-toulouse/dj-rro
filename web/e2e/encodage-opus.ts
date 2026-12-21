// Le banc de l'encodage Opus (#10), dans la page : encode des Stems par le vrai `encoderStem`, les
// relit par `decodeAudioData` et les compare à leur source.

import { validerMix } from "../src/bibliotheque/validation";
import { utiliserLangue } from "../src/i18n/i18n.svelte";
import { encoderStem } from "../src/import/encoder-stem";

const FREQUENCE = 48_000;
/** Décalage maximal cherché, en frames : plus que le retard de l'encodeur (312). */
const DECALAGE_MAX = 1_000;

type Canaux = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

export interface Mesure {
  frames: number;
  /** La durée décodée. */
  decodees: number;
  /** Le décalage qui ressemble le plus à la source, par corrélation croisée, en frames. */
  decalage: number;
  /** L'écart efficace à la source, sur le niveau efficace de la source. */
  ecart: number;
  /** Le même, sur les 20 dernières ms : la fin n'est pas coupée. */
  ecartFinal: number;
  octets: number;
}

const contexte = () => new OfflineAudioContext({ numberOfChannels: 2, length: 1, sampleRate: FREQUENCE });

/** Un son reproductible, différent d'un canal à l'autre : un accord, un balayage et des attaques. */
export function son(frames: number): Canaux {
  const canal = (base: number) =>
    Float32Array.from({ length: frames }, (_, i) => {
      const t = i / FREQUENCE;
      const accord = [1, 1.25, 1.5].reduce((s, r) => s + 0.1 * Math.sin(2 * Math.PI * base * r * t), 0);
      const balayage = 0.15 * Math.sin(2 * Math.PI * (200 * t + 150 * t * t));
      const frappe = 0.4 * Math.exp(-(t % 0.5) * 40) * Math.sin(2 * Math.PI * 90 * (t % 0.5));
      return accord + balayage + frappe;
    });
  return [canal(220), canal(330)];
}

/** Les canaux d'un Stem golden. */
export async function golden(chemin: string): Promise<Canaux> {
  const audio = await contexte().decodeAudioData(await (await fetch(`/golden/${chemin}`)).arrayBuffer());
  return [audio.getChannelData(0), audio.getChannelData(1)];
}

function decalageDe(a: Float32Array, b: Float32Array): number {
  let meilleur = { decalage: 0, somme: -Infinity };
  const n = Math.min(a.length, 2 * FREQUENCE);
  for (let d = -DECALAGE_MAX; d <= DECALAGE_MAX; d++) {
    let somme = 0;
    for (let i = DECALAGE_MAX; i < n - DECALAGE_MAX; i++) {
      somme += a[i] * b[i + d];
    }
    if (somme > meilleur.somme) meilleur = { decalage: d, somme };
  }
  return meilleur.decalage;
}

function ecartDe(a: Canaux, b: Canaux, debut: number): number {
  let signal = 0;
  let bruit = 0;
  a.forEach((canal, c) => {
    for (let i = debut; i < canal.length; i++) {
      signal += canal[i] ** 2;
      bruit += (canal[i] - b[c][i]) ** 2;
    }
  });
  return Math.sqrt(bruit / signal);
}

/** Encode `source`, qui reste intacte, et mesure ce que le navigateur en relit. */
export async function mesurer(source: Canaux): Promise<Mesure> {
  const fichier = await encoderStem(source[0].slice(), source[1].slice());
  const audio = await contexte().decodeAudioData(await fichier.arrayBuffer());
  const decode: Canaux = [audio.getChannelData(0), audio.getChannelData(1)];
  const frames = source[0].length;
  return {
    frames,
    decodees: audio.length,
    decalage: decalageDe(source[0], decode[0]),
    ecart: ecartDe(source, decode, 0),
    ecartFinal: ecartDe(source, decode, Math.max(0, frames - 960)),
    octets: fichier.size,
  };
}

/** L'écart à sa source d'un Stem golden encodé par ffmpeg, à 160 kbit/s. */
export async function ecartDeFfmpeg(lane: string): Promise<number> {
  const [source, encode] = await Promise.all([golden(`mixes/sinus-3-lanes/${lane}.flac`), golden(`mixes/opus/sinus-3-lanes/${lane}.opus`)]);
  return ecartDe(source, encode, 0);
}

/** La durée d'un Mix de trois Stems de `frames` encodés à la fois, d'après rro_page.wasm. */
export async function framesDuMix(frames: number): Promise<number> {
  const stems = await Promise.all(["green", "blue", "red"].map(async (l) => [`${l}.opus`, await encoderStem(...son(frames))] as [string, Blob]));
  const module = await WebAssembly.compileStreaming(fetch("/rro_page.wasm"));
  const json = (x: unknown) => new Blob([JSON.stringify(x)]);
  const mix = await validerMix(
    module,
    new Map([
      ["mix.json", json({ format: 1, title: "t", artist: "a" })],
      ["chart_easy.json", json({ format: 1, markers: [], notes: [], zones: [] })],
      ...stems,
    ]),
  );
  return mix.frames;
}

/** Deux encodages du même son donnent-ils les mêmes octets ? */
export async function reproductible(): Promise<boolean> {
  const [a, b] = await Promise.all([0, 1].map(async () => new Uint8Array(await (await encoderStem(...son(FREQUENCE))).arrayBuffer())));
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Le message français de l'erreur que donne l'encodage d'un Stem, ou `null`. */
export async function erreurDe(gauche: number, droite: number): Promise<string | null> {
  await utiliserLangue("fr");
  return encoderStem(new Float32Array(gauche), new Float32Array(droite)).then(
    () => null,
    (e: Error) => e.message,
  );
}
