// Ce que la Séparation demande au navigateur (#14) : WebGPU, le Worker et le rééchantillonnage.

import { ErreurJoueur } from "../i18n/erreurs";
import type { Executeur } from "../import/import-morceau";
import type { Canaux } from "../import/importer-stems";
import type { Precision } from "./modele";
import type { DemandeSeparation, ReponseSeparation } from "./separation.worker";

interface Carte {
  features: ReadonlySet<string>;
  info?: { isFallbackAdapter?: boolean };
}

/** La précision du modèle que WebGPU peut exécuter, ou `null` sans carte. ONNX Runtime n'ouvre pas un
 * modèle en fp16 sans `shader-f16`, que n'ont pas les cartes d'avant 2018 environ (GTX 10). Une carte
 * émulée ne compte pas : elle calcule sur le processeur. */
export async function webgpu(): Promise<Precision | null> {
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<Carte | null> } }).gpu;
  const carte = await gpu?.requestAdapter().catch(() => null);
  if (!carte || carte.info?.isFallbackAdapter) return null;
  return carte.features.has("shader-f16") ? "fp16" : "fp32";
}

/** Sépare dans un Worker, que l'annulation arrête. Les canaux de `morceau` sont transférés. */
export function separerHorsFil(
  morceau: Canaux,
  modele: Map<string, ArrayBuffer>,
  executeur: Executeur,
  progres: (fait: number, total: number) => void,
  signal: AbortSignal,
): Promise<Canaux[]> {
  const worker = new Worker(new URL("./separation.worker.ts", import.meta.url), { type: "module" });
  return new Promise<Canaux[]>((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Separation cancelled", "AbortError")));
    const echec = (detail: string) => reject(new ErreurJoueur("erreurs.separation.echec", { detail }));
    worker.onerror = (e) => echec(e.message);
    worker.onmessage = (e: MessageEvent<ReponseSeparation>) => {
      if ("avancement" in e.data) progres(...e.data.avancement);
      else if ("lanes" in e.data) resolve(e.data.lanes);
      else echec(e.data.erreur);
    };
    const demande: DemandeSeparation = { morceau, modele, executeur };
    worker.postMessage(demande, [morceau.gauche.buffer, morceau.droite.buffer, ...modele.values()]);
  }).finally(() => worker.terminate());
}

/** De 44,1 à 48 kHz, par le rééchantillonneur du navigateur. */
export async function reechantillonner({ gauche, droite }: Canaux): Promise<Canaux> {
  const contexte = new OfflineAudioContext({ numberOfChannels: 2, length: Math.round((gauche.length * 48_000) / 44_100), sampleRate: 48_000 });
  const tampon = contexte.createBuffer(2, gauche.length, 44_100);
  tampon.copyToChannel(gauche, 0);
  tampon.copyToChannel(droite, 1);
  const source = contexte.createBufferSource();
  source.buffer = tampon;
  source.connect(contexte.destination);
  source.start();
  const rendu = await contexte.startRendering();
  return { gauche: rendu.getChannelData(0), droite: rendu.getChannelData(1) };
}
