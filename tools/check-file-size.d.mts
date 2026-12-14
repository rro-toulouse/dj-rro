// Types de check-file-size.mjs, pour les tests de web/ (tsc).

export const LIMITE: number;
export function fichiersTropGros(racine?: string, limite?: number): { chemin: string; taille: number }[];
