/** La taille d'un titre géant, en vh : le mot le plus long tient dans la colonne, et un titre long
 * passe sur plusieurs lignes sans descendre sur les ondes. */
export function corpsDuTitre(texte: string): number {
  const mot = Math.max(1, ...texte.split(/\s+/).map((m) => m.length));
  const plafond = texte.length > 44 ? 11 : texte.length > 22 ? 16 : 27;
  return Math.min(plafond, 270 / mot);
}
