// La validation d'un Mix à l'import (PRD M16, ticket 2), par rro_page.wasm et à partir des octets
// bruts : `decodeAudioData` rééchantillonne et cacherait un Stem à 44,1 kHz. Les règles sont celles
// du chargement, en Rust (docs/web/page.md, « Validating a Mix on import »).

import { DIFFICULTES } from "../moteur/chargement";
import { LANES, stemDuFichier } from "../moteur/stems";
import * as P from "../partie/format";
import { ErreurPage, lireErreur, type ErreurWasm, type ExportsPage } from "../partie/juge-page";
import { lireLicence, type Licence } from "./licence";

/** Ce que la validation dit d'un Mix. */
export interface MixValide {
  /** `title` et `artist` de mix.json, vides s'ils manquent. */
  titre: string;
  artiste: string;
  /** Le champ `licence` de mix.json (PRD M17), s'il y est. */
  licence?: Licence;
  /** Les Difficultés dont le Mix a un Chart, dans l'ordre (`easy`, `expert`…). */
  difficultes: string[];
  /** La durée du Mix, en frames. */
  frames: number;
}

/**
 * Un Mix refusé par la validation (PRD M18, tickets 2 et 6) : le code de rro_page.wasm (`PasStereo`,
 * `DureeDifferente`…) et ses paramètres, décrits dans docs/web/page.md, « Errors ». `texteErreur`
 * l'affiche dans la langue du joueur.
 */
export class ErreurMix extends ErreurPage {
  constructor(erreur: ErreurWasm) {
    super(erreur);
    this.name = "ErreurMix";
  }
}

/** Le slot de validation du fichier `chemin` du Mix, ou `undefined` s'il n'en fait pas partie. */
export function slotDeValidation(chemin: string): number | undefined {
  if (chemin === "mix.json") {
    return P.MIX_SLOT_MIX_JSON;
  }
  const stem = stemDuFichier(chemin);
  if (stem) {
    return P.MIX_SLOT_STEM + LANES.length * stem.codec + stem.lane;
  }
  const sample = /^samples\/(\d{2})\.wav$/.exec(chemin);
  if (sample && Number(sample[1]) > 0) {
    return P.MIX_SLOT_SAMPLE + Number(sample[1]);
  }
  const chart = /^chart_(\w+)\.json$/.exec(chemin);
  const d = chart ? DIFFICULTES.indexOf(chart[1] as (typeof DIFFICULTES)[number]) : -1;
  return d >= 0 ? P.MIX_SLOT_CHART + d + 1 : undefined;
}

/**
 * Valide le Mix dont `fichiers` donne les fichiers, par chemin relatif au Mix, dans une instance neuve
 * de `module` (rro_page.wasm). Les fichiers inconnus sont ignorés. Un Mix refusé lève une
 * {@link ErreurMix}, que la page affiche par `texteErreur`.
 */
export async function validerMix(module: WebAssembly.Module, fichiers: Map<string, Blob>): Promise<MixValide> {
  const ex = new WebAssembly.Instance(module, {}).exports as unknown as ExportsPage;
  const page = ex.rro_page_new();
  const erreur = () => new ErreurMix(lireErreur(ex, page));
  try {
    // Un fichier à la fois : la mémoire du WASM tient le plus gros, pas tout le Mix.
    for (const [chemin, blob] of fichiers) {
      const slot = slotDeValidation(chemin);
      if (slot === undefined) {
        continue;
      }
      const octets = new Uint8Array(await blob.arrayBuffer());
      const ptr = ex.rro_page_mix_alloc(page, octets.length);
      new Uint8Array(ex.memory.buffer, ptr, octets.length).set(octets);
      if (ex.rro_page_mix_add(page, slot) !== 0) {
        throw erreur();
      }
    }
    const masque = ex.rro_page_mix_validate(page);
    if (masque < 0) {
      throw erreur();
    }
    const meta = JSON.parse(await fichiers.get("mix.json")!.text()) as { title?: unknown; artist?: unknown };
    return {
      titre: typeof meta.title === "string" ? meta.title : "",
      artiste: typeof meta.artist === "string" ? meta.artist : "",
      difficultes: DIFFICULTES.filter((_, i) => masque & (1 << i)),
      frames: ex.rro_page_mix_frames(page),
      licence: lireLicence(meta),
    };
  } finally {
    ex.rro_page_free(page);
  }
}
