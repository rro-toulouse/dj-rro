// Chargement d'un Mix, côté thread principal (PRD M12, ticket 4) : les fichiers du dossier du Mix
// deviennent un MessageChargement, transféré au worklet sans copie (port.postMessage).

import { Enveloppe, type Enveloppes } from "../signal/enveloppe";
import * as F from "./format";
import { stemDuFichier } from "./stems";

/** Un fichier texte du Mix (`mix.json`, le Chart), en octets. */
export interface FichierMix {
  /** SLOT_* de format.ts. */
  slot: number;
  octets: ArrayBuffer;
}

/** Un fichier audio décodé, un Float32Array par canal. */
export interface AudioMix {
  slot: number;
  frames: number;
  canaux: Float32Array[];
}

/** Ce que le thread principal transfère au worklet pour charger un Mix. */
export interface MessageChargement {
  /** 0 : sans Chart ; 1 à 5 : l'index + 1 de la Difficulté dans DIFFICULTES. */
  difficulte: number;
  fichiers: FichierMix[];
  audios: AudioMix[];
}

/** La part d'un AudioBuffer dont le chargement se sert. */
export interface AudioDecode {
  numberOfChannels: number;
  length: number;
  getChannelData(canal: number): Float32Array;
}

/** `decodeAudioData` d'un AudioContext à 48 kHz : le navigateur rééchantillonne au besoin. */
export type Decodeur = (octets: ArrayBuffer) => Promise<AudioDecode>;

/** Les Difficultés, dans l'ordre de `Difficulty::ALL` (rro-core) : le code est l'index + 1. */
export const DIFFICULTES = ["beginner", "easy", "medium", "hard", "expert"] as const;

/** Le fichier du Chart de la Difficulté `nom` : `chart_<nom>.json`, comme chart_file_name (Rust). */
export const fichierDuChart = (nom: string) => `chart_${nom}.json`;

const chart = (code: number) => fichierDuChart(DIFFICULTES[code - 1]);

/** Les Difficultés dont `chemins` contient le Chart, dans l'ordre. */
export function difficultesDisponibles(chemins: Iterable<string>): { code: number; nom: string }[] {
  const presents = new Set(chemins);
  return DIFFICULTES.map((nom, i) => ({ code: i + 1, nom })).filter(({ code }) => presents.has(chart(code)));
}

/** Le slot audio du fichier `chemin` du Mix, ou `undefined` s'il n'est pas audio. */
function slotAudio(chemin: string): number | undefined {
  const sample = /^samples\/(\d{2})\.wav$/.exec(chemin);
  if (sample) {
    return F.SLOT_SAMPLE + Number(sample[1]);
  }
  // Un Stem décodé n'a plus de codec : son slot est celui de sa Lane (SLOT_GREEN, SLOT_BLUE, SLOT_RED).
  const stem = stemDuFichier(chemin);
  return stem && F.SLOT_GREEN + stem.lane;
}

/**
 * Lit le Mix dont `fichiers` donne les fichiers, par chemin relatif au dossier du Mix : lit
 * `mix.json` et le Chart de `difficulte`, décode les Stems et les samples. Les autres fichiers
 * sont ignorés. Les règles du Mix (fichiers manquants, durées des Stems…) sont vérifiées en Rust.
 *
 * Le décodage se fait hors du thread principal : un Mix peut se lire d'avance pendant une Partie.
 */
export async function lireMix(
  fichiers: Map<string, Blob>,
  difficulte: number,
  decoder: Decodeur,
): Promise<MessageChargement> {
  const textes: [string, number][] = [["mix.json", F.SLOT_MIX_JSON]];
  if (difficulte > 0) {
    textes.push([chart(difficulte), F.SLOT_CHART]);
  }
  const lectures = textes.flatMap(([chemin, slot]) => {
    const blob = fichiers.get(chemin);
    return blob ? [blob.arrayBuffer().then((octets): FichierMix => ({ slot, octets }))] : [];
  });
  const decodages = [...fichiers].flatMap(([chemin, blob]) => {
    const slot = slotAudio(chemin);
    if (slot === undefined) {
      return [];
    }
    return [
      blob
        .arrayBuffer()
        .then(decoder)
        .then(
          (audio): AudioMix => ({
            slot,
            frames: audio.length,
            canaux: Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c)),
          }),
        ),
    ];
  });
  return {
    difficulte,
    fichiers: await Promise.all(lectures),
    audios: await Promise.all(decodages),
  };
}

/** Un Mix prêt pour le worklet : le message, ses tampons, à transférer sans copie, et les enveloppes des
 * Stems (ADR 0022), calculées avant le transfert. */
export function preparerMix(message: MessageChargement): { message: MessageChargement; transfert: ArrayBuffer[]; enveloppes: Enveloppes } {
  const transfert = [
    ...message.fichiers.map((f) => f.octets),
    ...message.audios.flatMap((a) => a.canaux.map((c) => c.buffer as ArrayBuffer)),
  ];
  const enveloppe = (slot: number) => Enveloppe.calculer(message.audios.find((a) => a.slot === slot)?.canaux ?? []);
  const enveloppes = { green: enveloppe(F.SLOT_GREEN), blue: enveloppe(F.SLOT_BLUE), red: enveloppe(F.SLOT_RED) };
  return { message, transfert, enveloppes };
}

/** Message du thread principal au processeur `rro-moteur`, par son port. */
export type MessageProcesseur =
  | { type: "charger"; message: MessageChargement }
  | { type: "memoire" }
  | { type: "arreter" };

/** Réponse du processeur à `charger` ou à `memoire` (taille de la mémoire du WASM, en octets). */
export type ReponseProcesseur =
  | { type: "charge" }
  | { type: "erreur"; texte: string }
  | { type: "memoire"; octets: number };
