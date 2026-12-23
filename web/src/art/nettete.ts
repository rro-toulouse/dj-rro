// La netteté du Highway pendant une Partie (« Sharpness », CONTEXT.md) : le lissage de ses bords, en trois niveaux.

/** Le nombre d'échantillons MSAA de chaque niveau ; 0 : aucun lissage. */
export const ECHANTILLONS = { basse: 0, moyenne: 2, haute: 4 } as const;

export type Nettete = keyof typeof ECHANTILLONS;

/** Le choix du joueur : « auto », la meilleure netteté que la machine tient, ou un niveau forcé. */
export type ReglageNettete = "auto" | Nettete;

/** Un niveau de netteté, relu ; `null` s'il est inconnu. */
export function netteteLue(brut: unknown): Nettete | null {
  return typeof brut === "string" && Object.hasOwn(ECHANTILLONS, brut) ? (brut as Nettete) : null;
}
