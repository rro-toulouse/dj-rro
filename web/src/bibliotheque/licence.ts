// La licence d'un Mix (PRD M17, ticket 2 ; ADR 0006 et 0019 amendés) : le champ `licence` de mix.json,
// `{spdx, auteur, source}`, que les chargeurs ignorent : il ne change pas le `format`. Il est
// facultatif pour un Mix importé, obligatoire pour un Mix livré, dont la licence doit être acceptée.

/** La licence d'un Mix, pour l'attribution. */
export interface Licence {
  /** L'identifiant SPDX : `CC0-1.0`, `CC-BY-4.0`, `CC-BY-SA-4.0` ou `LicenseRef-autorisation` pour un Mix livré. */
  spdx: string;
  auteur: string;
  /** D'où vient le morceau, en général une URL. */
  source: string;
}

/**
 * Les licences d'un Mix livré : CC0 1.0, CC BY 4.0, CC BY-SA 4.0, ou une autorisation écrite (hors du repo) qui
 * nomme la redistribution, le découpage en Stems, la modification et l'usage dans un jeu public. Ni NC
 * ni ND : ND interdit le découpage, NC ne s'accorde pas avec une démo publique.
 */
export const LICENCES_ACCEPTEES: readonly string[] = ["CC0-1.0", "CC-BY-4.0", "CC-BY-SA-4.0", "LicenseRef-autorisation"];

/** La licence du mix.json lu (`meta`), ou `undefined` s'il n'en a pas ou qu'elle est mal formée. */
export function lireLicence(meta: unknown): Licence | undefined {
  const l = (meta as { licence?: unknown } | null)?.licence as Partial<Record<keyof Licence, unknown>> | undefined;
  if (typeof l !== "object" || l === null) {
    return undefined;
  }
  const { spdx, auteur, source } = l;
  return typeof spdx === "string" && spdx !== "" && typeof auteur === "string" && typeof source === "string" ? { spdx, auteur, source } : undefined;
}

/** Si un Mix livré peut porter `licence`. */
export function licenceAcceptee(licence: Licence): boolean {
  return LICENCES_ACCEPTEES.includes(licence.spdx);
}
