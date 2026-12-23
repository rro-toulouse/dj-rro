// La Difficulté retenue : la dernière que le joueur a choisie, la même pour la Bibliothèque et les
// Playlists, gardée dans les réglages. Un Mix qui ne l'a pas propose la plus proche sans changer ce qui
// est retenu : seul un choix du joueur le change.

import { DIFFICULTES } from "../moteur/chargement";

/** Medium : la Difficulté retenue tant que le joueur n'en a choisi aucune. */
export const DIFFICULTE_PAR_DEFAUT = 3;

/** Où les écrans lisent et écrivent la Difficulté retenue, de 1 (Beginner) à 5 (Expert). */
export interface MemoireDifficulte {
  readonly difficulte: number;
  retenir(code: number): void;
}

/** Une mémoire qui ne dépasse pas l'écran. */
export function memoireLocale(): MemoireDifficulte {
  let difficulte = DIFFICULTE_PAR_DEFAUT;
  return {
    get difficulte() {
      return difficulte;
    },
    retenir: (code) => void (difficulte = code),
  };
}

/** La Difficulté gardée, relue : un code de 1 à 5, sinon celle par défaut. */
export function difficulteLue(brut: unknown): number {
  return Number.isInteger(brut) && (brut as number) >= 1 && (brut as number) <= DIFFICULTES.length ? (brut as number) : DIFFICULTE_PAR_DEFAUT;
}

/** La Difficulté à proposer parmi `codes`, triés : la retenue, sinon la plus proche en dessous, sinon
 * la plus proche au-dessus ; `null` sans Difficulté. */
export function difficulteProposee(codes: readonly number[], retenue: number): number | null {
  return codes.filter((c) => c <= retenue).at(-1) ?? codes[0] ?? null;
}
