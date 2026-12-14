// Les sources d'un import de Mix natif (PRD M16, ticket 2) : un dossier (src/page/dossier.ts) ou un
// zip, lu par fflate. La racine contient mix.json, ou un unique dossier qui le contient. Seuls les
// fichiers du format natif sont gardés : les autres ne sont pas copiés dans l'OPFS.

import { unzip } from "fflate";
import { ErreurJoueur } from "../i18n/erreurs";
import { DIFFICULTES } from "../moteur/chargement";
import { NOMS_DES_STEMS } from "../moteur/stems";

const NATIFS = new Set(["mix.json", ...NOMS_DES_STEMS.map((s) => s.chemin), ...DIFFICULTES.map((d) => `chart_${d}.json`)]);
const SAMPLE = /^samples\/\d{2}\.wav$/;

/** Le fichier `chemin`, relatif au Mix, est-il du format natif ? */
export function estDuFormatNatif(chemin: string): boolean {
  return NATIFS.has(chemin) || SAMPLE.test(chemin);
}

/** Les fichiers que les systèmes ajoutent d'eux-mêmes, dans un zip ou un dossier. */
const systeme = (chemin: string) => chemin.startsWith("__MACOSX/") || chemin.split("/").some((n) => n.startsWith("."));

/**
 * Les fichiers du Mix de `source`, par chemin relatif au Mix : ceux de la racine si elle contient
 * mix.json, sinon ceux de l'unique dossier qui le contient. Lève une `Error` lisible sinon.
 */
export function fichiersDuMix(source: Map<string, Blob>): Map<string, Blob> {
  let prefixe = "";
  if (!source.has("mix.json")) {
    const candidats = [...source.keys()].filter((c) => !systeme(c) && /^[^/]+\/mix\.json$/.test(c));
    if (candidats.length !== 1) {
      throw new ErreurJoueur(candidats.length === 0 ? "erreurs.import.sansMixJson" : "erreurs.import.plusieursMixJson");
    }
    prefixe = candidats[0].slice(0, -"mix.json".length);
  }
  const fichiers = new Map<string, Blob>();
  for (const [chemin, blob] of source) {
    if (chemin.startsWith(prefixe) && estDuFormatNatif(chemin.slice(prefixe.length))) {
      fichiers.set(chemin.slice(prefixe.length), blob);
    }
  }
  return fichiers;
}

/** Les fichiers du zip `zip`, par chemin dans le zip ; les dossiers n'y sont pas. */
export async function depuisZip(zip: Blob): Promise<Map<string, Blob>> {
  const octets = new Uint8Array(await zip.arrayBuffer());
  const contenu = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
    unzip(octets, (erreur, fichiers) => (erreur ? reject(new ErreurJoueur("erreurs.import.zipIllisible", { detail: erreur.message })) : resolve(fichiers))),
  );
  return new Map(
    Object.entries(contenu)
      .filter(([chemin]) => !chemin.endsWith("/"))
      .map(([chemin, donnees]) => [chemin, new Blob([donnees as Uint8Array<ArrayBuffer>])]),
  );
}
