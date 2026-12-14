// Types de fetch-content.mjs, pour les tests de web/ (tsc).

export const BASE: string;
export function options(argv: string[]): Record<string, string>;
export function recupererContenu(o?: {
  content?: string;
  base?: string;
  sortie?: string;
  fetch?: (url: string) => Promise<Response>;
}): Promise<{ slug: string; empreinte: string; telecharges: number }[]>;
