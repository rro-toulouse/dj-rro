// Types de publish-content.mjs, pour les tests de web/ (tsc).

export const BUCKET: string;
export const CACHE_CONTROL: string;
export function publierContenu(o: {
  content?: string;
  audio: string;
  envoyer?: (cle: string, fichier: string, type: string) => Promise<void> | void;
  existe?: (cle: string, taille: number) => Promise<boolean>;
}): Promise<{ manifeste: { format: number; mixes: unknown[] }; aPousser: { cle: string; fichier: string; type: string }[] }>;
