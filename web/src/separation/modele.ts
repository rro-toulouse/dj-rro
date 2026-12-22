// Le modèle de Séparation et le WASM d'ONNX Runtime (#14, ADR 0016, ADR 0019) : servis par l'origine du
// contenu, sous `modeles/<sha256>/<nom>`, téléchargés au premier Import, vérifiés par SHA-256 et gardés
// dans l'OPFS. Le WASM y va aussi : il dépasse la taille de fichier que Cloudflare Pages accepte.

import { ErreurJoueur } from "../i18n/erreurs";
import manifeste from "./modele.json";

export type Precision = "fp16" | "fp32";

export interface FichierModele {
  nom: string;
  /** Absente pour un fichier commun aux deux précisions. */
  precision?: Precision;
  taille: number;
  sha256: string;
}

export interface ManifesteModele {
  fichiers: FichierModele[];
}

export interface OutilsModele {
  opfs: FileSystemDirectoryHandle;
  fetch?: (url: string) => Promise<Response>;
  signal?: AbortSignal;
}

/** Le modèle du jeu, `modele.json` : Spleeter 4 stems en fp16 et en fp32 (poids de Deezer,
 * `docs/import/separation.md`) et le WASM d'`onnxruntime-web`, à changer avec sa version. */
export const MODELE = manifeste as ManifesteModele;

/** Les seuls fichiers à télécharger pour séparer en `precision`. */
export function enPrecision({ fichiers }: ManifesteModele, precision: Precision): ManifesteModele {
  return { fichiers: fichiers.filter((f) => f.precision === undefined || f.precision === precision) };
}

const DOSSIER = "modele";

async function empreinte(octets: ArrayBuffer): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", octets));
  return Array.from(h, (o) => o.toString(16).padStart(2, "0")).join("");
}

/** Le fichier gardé, ou `null` s'il manque ou ne vaut plus son SHA-256. */
async function duCache(dossier: FileSystemDirectoryHandle, { sha256 }: FichierModele): Promise<ArrayBuffer | null> {
  try {
    const octets = await (await (await dossier.getFileHandle(sha256)).getFile()).arrayBuffer();
    return (await empreinte(octets)) === sha256 ? octets : null;
  } catch (e) {
    if (e instanceof DOMException && e.name === "NotFoundError") return null;
    throw e;
  }
}

async function telecharger(url: string, recu: (octets: number) => void, fetch: (url: string) => Promise<Response>): Promise<ArrayBuffer> {
  try {
    const reponse = await fetch(url);
    if (!reponse.ok || !reponse.body) throw new Error(`${url} : ${reponse.status}`);
    const morceaux: Uint8Array<ArrayBuffer>[] = [];
    const lecteur = reponse.body.getReader();
    for (let lu = await lecteur.read(); !lu.done; lu = await lecteur.read()) {
      morceaux.push(lu.value);
      recu(lu.value.length);
    }
    return await new Blob(morceaux).arrayBuffer();
  } catch (e) {
    throw new ErreurJoueur("erreurs.separation.modeleIndisponible", { cause: e });
  }
}

/** Les fichiers du manifeste, par nom. `base` est le dossier `modeles/` de l'origine du contenu. */
export async function chargerModele(
  manifeste: ManifesteModele,
  base: string,
  outils: OutilsModele,
  progres: (recus: number, total: number) => void = () => {},
): Promise<Map<string, ArrayBuffer>> {
  const dossier = await outils.opfs.getDirectoryHandle(DOSSIER, { create: true });
  const total = manifeste.fichiers.reduce((s, f) => s + f.taille, 0);
  let recus = 0;
  const fichiers = new Map<string, ArrayBuffer>();
  for (const fichier of manifeste.fichiers) {
    let octets = await duCache(dossier, fichier);
    if (octets) {
      progres((recus += fichier.taille), total);
    } else {
      octets = await telecharger(`${base}${fichier.sha256}/${fichier.nom}`, (n) => progres((recus += n), total), outils.fetch ?? ((u) => fetch(u, { signal: outils.signal })));
      if ((await empreinte(octets)) !== fichier.sha256) {
        throw new ErreurJoueur("erreurs.separation.modeleCorrompu", { fichier: fichier.nom });
      }
      const ecriture = await (await dossier.getFileHandle(fichier.sha256, { create: true })).createWritable();
      await ecriture.write(new Blob([octets]));
      await ecriture.close();
    }
    fichiers.set(fichier.nom, octets);
  }
  return fichiers;
}
