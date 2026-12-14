// Les chemins absolus d'un .blend (PRD M20, ticket 6) : les .blend d'art/ ne doivent porter aucun
// chemin du poste (lettre de lecteur Windows, /Users/..., /home/...), qui révélerait son arborescence.
//
// Blender 5 compresse les .blend en zstd au format « seekable » : des trames indépendantes, suivies
// d'une trame à ignorer qui porte leur table. Node ne lit d'une traite que la première trame : on
// les décompresse une à une d'après la table.

import { zstdDecompressSync } from "node:zlib";

const ZSTD = 0xfd2fb528;
const SEEKABLE = 0x8f92eab1;

/** Le contenu d'un .blend, décompressé s'il l'est. */
export function contenuBlend(fichier) {
  if (fichier.length < 4 || fichier.readUInt32LE(0) !== ZSTD) return fichier;
  const fin = fichier.length;
  if (fichier.readUInt32LE(fin - 4) !== SEEKABLE) throw new Error("zstd sans table de trames : pas un .blend de Blender");
  const trames = fichier.readUInt32LE(fin - 9);
  const taille = fichier[fin - 5] & 0x80 ? 12 : 8;
  const table = fin - 9 - trames * taille;
  const parts = [];
  for (let i = 0, debut = 0; i < trames; i++) {
    const compressee = fichier.readUInt32LE(table + i * taille);
    parts.push(zstdDecompressSync(fichier.subarray(debut, debut + compressee)));
    debut += compressee;
  }
  return Buffer.concat(parts);
}

/** Lettre de lecteur, ou dossier d'utilisateur macOS et Linux, jusqu'au premier octet non imprimable. */
const ABSOLU = /(?<![A-Za-z0-9])[A-Za-z]:[\\/][\x20-\x7e]*|\/(?:Users|home)\/[\x20-\x7e]*/g;

/** Les chemins absolus des chaînes d'un .blend. */
export function cheminsAbsolus(fichier) {
  return [...contenuBlend(fichier).toString("latin1").matchAll(ABSOLU)].map((m) => m[0]);
}
