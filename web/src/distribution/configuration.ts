// La configuration lue à l'exécution (PRD M19, ticket 1) : le bundle est le même dans le container et
// sur la démo en ligne. `config.json`, servi à côté des pages, donne la base des URL de l'audio des
// Mix livrés : `{ "contenu": "https://content.dj-rro.party/" }` sur la démo. Sans ce fichier, la
// base est `/content/`, sur la même origine. Le container, qui contient l'audio, sert
// `{ "contenu": "/content/" }` pour éviter le 404 dans la console.
// Le chargement de l'audio des Mix livrés (PRD M17, ticket 3) s'y branche.

import { ErreurJoueur } from "../i18n/erreurs";

/** Base des URL de l'audio quand `config.json` ne la donne pas. */
export const BASE_DU_CONTENU = "/content/";

export interface Configuration {
  /** Base des URL de l'audio des Mix livrés, terminée par `/`. */
  contenu: string;
}

type Fetch = (url: string) => Promise<Response>;

/** La configuration de `/config.json`, ou celle par défaut s'il n'existe pas. */
export async function lireConfiguration(f: Fetch = (url) => fetch(url, { cache: "no-cache" })): Promise<Configuration> {
  let brut: unknown;
  try {
    const r = await f("/config.json");
    if (r.status === 404) return { contenu: BASE_DU_CONTENU };
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    brut = await r.json();
  } catch (e) {
    throw new ErreurJoueur("erreurs.configuration.illisible", { detail: e instanceof Error ? e.message : String(e) });
  }
  const contenu = (brut as { contenu?: unknown } | null)?.contenu;
  if (typeof contenu !== "string" || contenu === "") return { contenu: BASE_DU_CONTENU };
  return { contenu: contenu.endsWith("/") ? contenu : `${contenu}/` };
}
