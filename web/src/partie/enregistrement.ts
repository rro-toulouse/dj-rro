// L'Enregistrement d'une Partie (PRD M16, ticket 3 ; ADR 0017 amendé) : de quoi la rejouer et
// retrouver son score.
//
// - les commandes appliquées au moteur, telles que le journal du worklet les rend (8 mots chacune,
//   `at` = Output Clock du bloc qui l'a appliquée) : remises dans un moteur neuf, elles s'appliquent
//   aux mêmes blocs, et le moteur, déterministe, rend les mêmes Engine Events ;
// - pour chaque tick de la Partie, le nombre d'Engine Events lus et la Song Position passée au
//   Judge : le Judge peut clore un Miss un bloc en avance, si bien que rejouer à d'autres instants
//   ne redonnerait pas forcément le même score ;
// - les offsets et la latence de sortie, déjà dans le journal, gardés à part pour être lus sans
//   rejeu.
//
// Format binaire, petit-boutiste, compressé par zlib (fflate) :
//
// | Octets | Champ |
// |---|---|
// | 0 | `RROE` |
// | 4 | version (u32) : 1 |
// | 8 | drapeaux (u32) : bit 0, complet |
// | 12 | nombre de commandes (u32) |
// | 16 | nombre de ticks (u32) |
// | 20 | réservé (u32) |
// | 24 | offset audio, offset vidéo, latence de sortie, Output Clock de fin (f64, en frames) |
// | 56 | commandes (32 octets chacune), puis Song Positions (f64), puis Engine Events lus (u32) |

import { unzlibSync, zlibSync } from "fflate";
import * as F from "../moteur/format";

export interface DonneesEnregistrement {
  /** Les commandes appliquées, dans l'ordre : 8 mots chacune (`lireCommande`). */
  commandes: Int32Array;
  /** Engine Events lus à chaque tick. */
  evenements: Uint32Array;
  /** Song Position passée au Judge à chaque tick, en frames. */
  positions: Float64Array;
  /** Offsets de calibration appliqués à la fin de la Partie, en frames. */
  offsets: { audio: number; video: number };
  /** Latence de sortie appliquée à la fin de la Partie, en frames. */
  latence: number;
  /** Output Clock du snapshot du dernier tick : le rejeu rend le moteur jusque-là. */
  fin: number;
  /** `false` si une commande du journal ou un Engine Event a été perdu : le rejeu peut différer. */
  complet: boolean;
}

/** `RROE`, lu en u32 petit-boutiste. */
const MAGIQUE = 0x454f5252;
const VERSION = 1;
const ENTETE = 56;
const OCTETS_COMMANDE = F.MOTS_COMMANDE * 4;

/** L'Enregistrement, compressé. */
export function encoderEnregistrement(d: DonneesEnregistrement): Uint8Array {
  const nCommandes = d.commandes.length / F.MOTS_COMMANDE;
  const nTicks = d.positions.length;
  const brut = new ArrayBuffer(ENTETE + nCommandes * OCTETS_COMMANDE + nTicks * 12);
  const vue = new DataView(brut);
  vue.setUint32(0, MAGIQUE, true);
  vue.setUint32(4, VERSION, true);
  vue.setUint32(8, d.complet ? 1 : 0, true);
  vue.setUint32(12, nCommandes, true);
  vue.setUint32(16, nTicks, true);
  vue.setFloat64(24, d.offsets.audio, true);
  vue.setFloat64(32, d.offsets.video, true);
  vue.setFloat64(40, d.latence, true);
  vue.setFloat64(48, d.fin, true);
  let o = ENTETE;
  new Uint8Array(brut, o, d.commandes.byteLength).set(new Uint8Array(d.commandes.buffer, d.commandes.byteOffset, d.commandes.byteLength));
  o += d.commandes.byteLength;
  for (let i = 0; i < nTicks; i++, o += 8) {
    vue.setFloat64(o, d.positions[i], true);
  }
  for (let i = 0; i < nTicks; i++, o += 4) {
    vue.setUint32(o, d.evenements[i], true);
  }
  return zlibSync(new Uint8Array(brut));
}

/** Relit un Enregistrement compressé ; lève une erreur si ce n'en est pas un. */
export function decoderEnregistrement(octets: Uint8Array): DonneesEnregistrement {
  let brut: Uint8Array;
  try {
    brut = unzlibSync(octets);
  } catch (e) {
    throw new Error(`unreadable Enregistrement: ${e instanceof Error ? e.message : String(e)}`);
  }
  const vue = new DataView(brut.buffer, brut.byteOffset, brut.byteLength);
  if (brut.byteLength < ENTETE || vue.getUint32(0, true) !== MAGIQUE) {
    throw new Error("not an Enregistrement");
  }
  const version = vue.getUint32(4, true);
  if (version !== VERSION) {
    throw new Error(`Enregistrement version ${version}, this game reads version ${VERSION}`);
  }
  const nCommandes = vue.getUint32(12, true);
  const nTicks = vue.getUint32(16, true);
  if (brut.byteLength !== ENTETE + nCommandes * OCTETS_COMMANDE + nTicks * 12) {
    throw new Error("truncated Enregistrement");
  }
  let o = ENTETE;
  const commandes = new Int32Array(nCommandes * F.MOTS_COMMANDE);
  new Uint8Array(commandes.buffer).set(brut.subarray(o, o + commandes.byteLength));
  o += commandes.byteLength;
  const positions = new Float64Array(nTicks);
  for (let i = 0; i < nTicks; i++, o += 8) {
    positions[i] = vue.getFloat64(o, true);
  }
  const evenements = new Uint32Array(nTicks);
  for (let i = 0; i < nTicks; i++, o += 4) {
    evenements[i] = vue.getUint32(o, true);
  }
  return {
    commandes,
    evenements,
    positions,
    offsets: { audio: vue.getFloat64(24, true), video: vue.getFloat64(32, true) },
    latence: vue.getFloat64(40, true),
    fin: vue.getFloat64(48, true),
    complet: (vue.getUint32(8, true) & 1) !== 0,
  };
}
