// Le Web Worker de la Séparation (#14) : le morceau à 44,1 kHz et le modèle entrent, les trois Lanes
// sortent. ONNX Runtime tourne ici, sur WebGPU ou sur le processeur ; son WASM vient avec le modèle
// (`modele.ts`).

import * as ort from "onnxruntime-web/webgpu";
import type { Executeur } from "../import/import-morceau";
import type { Canaux } from "../import/importer-stems";
import { separer } from "./spleeter";

export interface DemandeSeparation {
  morceau: Canaux;
  modele: Map<string, ArrayBuffer>;
  executeur: Executeur;
}

export type ReponseSeparation = { avancement: [number, number] } | { lanes: Canaux[] } | { erreur: string };

/** Les sorties du modèle, dans l'ordre que `separer` attend. */
const SORTIES = ["vocals", "drums", "bass", "other"];

async function traiter({ morceau, modele, executeur }: DemandeSeparation): Promise<Canaux[]> {
  const fichier = (suffixe: string) => [...modele].find(([nom]) => nom.endsWith(suffixe))![1];
  ort.env.wasm.wasmBinary = fichier(".wasm");
  const sessions: ort.InferenceSession[] = [];
  for (const sortie of SORTIES) {
    const octets = new Uint8Array(fichier(`${sortie}.fp16.onnx`));
    sessions.push(await ort.InferenceSession.create(octets, { executionProviders: [executeur] }));
  }
  return separer(
    morceau,
    async (x, blocs) => {
      const entree = new ort.Tensor("float32", x, [2, blocs, 512, 1024]);
      const estimations: Float32Array[] = [];
      for (const session of sessions) {
        const { y } = await session.run({ x: entree });
        estimations.push((await y.getData()) as Float32Array);
        y.dispose();
      }
      return estimations;
    },
    (fait, total) => self.postMessage({ avancement: [fait, total] } satisfies ReponseSeparation),
  );
}

async function recevoir(e: MessageEvent<DemandeSeparation>): Promise<void> {
  try {
    const lanes = await traiter(e.data);
    self.postMessage({ lanes } satisfies ReponseSeparation, { transfer: lanes.flatMap((l) => [l.gauche.buffer, l.droite.buffer]) });
  } catch (erreur) {
    self.postMessage({ erreur: erreur instanceof Error ? erreur.message : String(erreur) } satisfies ReponseSeparation);
  }
}

// Après le build, les threads d'ONNX Runtime (nommés `em-pthread`) exécutent ce même fichier : leur
// écouter nos messages écraserait le leur, et la Séparation resterait à 0 %.
if (self.name !== "em-pthread") {
  self.onmessage = recevoir;
}
