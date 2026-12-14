// La table des noms des Stems (PRD M17, ticket 1 ; ADR 0006 amendé), la même que
// `stem_file_names` (engine/rro-adapters/src/native.rs ; tests/stems.test.ts le vérifie) : chaque
// Lane a son Stem `green`, `blue` ou `red`, en `.flac` ou en `.opus`. Les règles du Mix (un seul
// fichier par Lane, le même codec pour les trois) sont vérifiées en Rust, à la validation.

/** Les Lanes, dans l'ordre des Stems et des slots du moteur. */
export const LANES = ["green", "blue", "red"] as const;
/** Les codecs d'un Stem, par leur extension, dans l'ordre de `STEM_EXTENSIONS` (Rust). */
export const CODECS = ["flac", "opus"] as const;

/** Un nom de Stem accepté : sa Lane et son codec (index dans LANES et CODECS), et son chemin. */
export interface NomDeStem {
  lane: number;
  codec: number;
  chemin: string;
}

/** Les noms acceptés, par Lane puis par codec : green.flac, green.opus, blue.flac… */
export const NOMS_DES_STEMS: readonly NomDeStem[] = LANES.flatMap((l, lane) =>
  CODECS.map((c, codec) => ({ lane, codec, chemin: `${l}.${c}` })),
);

const PAR_CHEMIN = new Map(NOMS_DES_STEMS.map((s) => [s.chemin, s]));

/** Le Stem dont `chemin` (relatif au Mix) est le fichier, ou `undefined` si ce n'en est pas un. */
export function stemDuFichier(chemin: string): NomDeStem | undefined {
  return PAR_CHEMIN.get(chemin);
}
