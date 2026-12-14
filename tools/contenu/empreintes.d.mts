// Types de empreintes.mjs, pour les tests de web/ (tsc).

export const STEMS: readonly string[];
export const DIFFICULTES: readonly string[];
export const SAMPLE: RegExp;
export function fichierDuChart(difficulte: string): string;
export function cheminsCouverts(chemins: Iterable<string>): string[];

export interface Empreintes {
  empreinte: string;
  charts: Record<string, string>;
}

export function calculerEmpreintes(fichiers: Map<string, Uint8Array>): Empreintes;
