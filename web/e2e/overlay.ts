// Lecture de l'overlay de debug du jeu (Debug.svelte, PRD M14) par la mesure de performance (CA-5).

export interface MesureOverlay {
  /** Centiles du temps de frame, en ms. */
  p50: number;
  p99: number;
  /** Frames au-delà de 16,7 ms, sur `frames` mesurées depuis le début de la Partie. */
  auDela: number;
  frames: number;
  /** Engine Events jetés (PRD M13). */
  jetes: number;
  /** Étapes de qualité que le jeu a lâchées (ADR 0022). */
  baisses: number;
}

/** Lit l'overlay : `frame p50 X ms · p99 Y ms`, `> 16,7 ms : N / F`, `Engine Events jetés : J`,
 * `Qualité lâchée : B / T`. */
export function lireOverlay(texte: string): MesureOverlay {
  const m = /p50 ([\d.]+) ms · p99 ([\d.]+) ms\s+> 16,7 ms : (\d+) \/ (\d+)\s+Engine Events jetés : (\d+)\s+Qualité lâchée : (\d+) \/ \d+/.exec(texte);
  if (!m) {
    throw new Error(`overlay de debug illisible : ${texte}`);
  }
  return { p50: Number(m[1]), p99: Number(m[2]), auDela: Number(m[3]), frames: Number(m[4]), jetes: Number(m[5]), baisses: Number(m[6]) };
}
