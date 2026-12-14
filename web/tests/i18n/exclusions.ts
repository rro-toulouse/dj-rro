// Les composants que le balayage de CA-2 (balayage.test.ts) laisse de côté (PRD M18).
//
// Les tickets d'extraction (#350 à #353) ont vidé `EN_ATTENTE` ; le ticket 7 (#354) vérifie qu'elle
// reste vide. Seuls les outils de développement restent exclus.

/** Les écrans pas encore extraits : aucun depuis M18. */
export const EN_ATTENTE: readonly string[] = [];

/** Les outils de développement, en anglais et sans catalogue : exclus pour de bon. */
export const OUTILS: readonly string[] = ["src/jeu/ui/Debug.svelte"];
