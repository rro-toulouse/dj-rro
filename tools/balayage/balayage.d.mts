// Types de balayage.mjs, pour les tests de web/ (tsc).

export const LISTE_PAR_DEFAUT: string;
export const FAMILLES: readonly string[];
export const EXCLUS: readonly string[];

export interface Terme {
  famille: string;
  prefixe: boolean;
  binaire: boolean;
}
export interface Liste {
  termes: Map<string, Terme>;
}
export interface Occurrence {
  ligne: number;
  empreinte: string;
  famille: string;
}

export function normaliser(texte: string): string;
export function empreinte(terme: string): string;
export function ligneDeListe(terme: string, famille: string, prefixe: boolean): string;
export function lireListe(texte: string): Liste;
export function estBinaire(octets: Uint8Array): boolean;
export function estNoreply(adresse: string): boolean;
export function balayerTexte(contenu: string | Uint8Array, liste: Liste, o?: { binaire?: boolean }): Occurrence[];
export function masquer(texte: string, liste: Liste): string;
export function balayerDepot(o: {
  racine: string;
  liste: Liste;
  commits?: string;
  branche?: string;
  refs?: boolean;
}): { occurrences: (Occurrence & { ou: string })[]; auteurs: string[] };
export function rapport(
  r: { occurrences: (Occurrence & { ou: string })[]; auteurs: string[] },
  liste: Liste,
): { lignes: string[]; resume: string[] };
