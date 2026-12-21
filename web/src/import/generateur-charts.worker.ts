// Le Web Worker d'`AtelierCharts` : il garde le générateur d'un Import d'une demande à l'autre.

import { ErreurPage, type ErreurWasm } from "../partie/juge-page";
import { GenerateurCharts, type Charts } from "./generateur-charts";

/** Une demande à la fois ; chacune reçoit une réponse. */
export type DemandeCharts =
  | { type: "ouvrir"; module: WebAssembly.Module }
  | { type: "stem"; lane: number; gauche: Float32Array<ArrayBuffer>; droite: Float32Array<ArrayBuffer> }
  | { type: "analyser"; bpm: number | undefined }
  | { type: "changerBpm"; bpm: number };

export interface ResultatCharts {
  bpm: number;
  tempoInstable: boolean;
  charts: Charts;
}

/** `refus` : un refus de rro_page.wasm ; `erreur` : une panne. */
export type ReponseCharts = { resultat: ResultatCharts | null } | { refus: ErreurWasm } | { erreur: string };

let generateur: GenerateurCharts;

function traiter(demande: DemandeCharts): ResultatCharts | null {
  switch (demande.type) {
    case "ouvrir":
      generateur = GenerateurCharts.creer(demande.module);
      return null;
    case "stem":
      generateur.ajouterStem(demande.lane, demande.gauche, demande.droite);
      return null;
    case "analyser":
      generateur.analyser(demande.bpm);
      break;
    case "changerBpm":
      generateur.changerBpm(demande.bpm);
      break;
  }
  return { bpm: generateur.bpm, tempoInstable: generateur.tempoInstable, charts: generateur.charts() };
}

function repondre(demande: DemandeCharts): ReponseCharts {
  try {
    return { resultat: traiter(demande) };
  } catch (e) {
    if (e instanceof ErreurPage) {
      return { refus: { code: e.code, params: e.params as Record<string, unknown>, message: e.code } };
    }
    return { erreur: e instanceof Error ? e.message : String(e) };
  }
}

self.onmessage = (e: MessageEvent<DemandeCharts>) => self.postMessage(repondre(e.data));
