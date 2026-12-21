// La génération des Charts d'un Import, hors du thread principal (ADR 0016).

import { ErreurJoueur } from "../i18n/erreurs";
import { ErreurPage } from "../partie/juge-page";
import type { DemandeCharts, ReponseCharts, ResultatCharts } from "./generateur-charts.worker";

export type { ResultatCharts };

/**
 * Les Charts d'un Mix en cours d'Import : `ouvrir`, `ajouterStem` pour chaque Lane, `analyser`, puis
 * `changerBpm` au besoin, et `fermer`. Une demande à la fois. Un refus de rro_page.wasm lève une
 * `ErreurPage` et laisse l'atelier ouvert ; après `TempoIntrouvable`, `analyser` avec un BPM suffit.
 */
export class AtelierCharts {
  private constructor(private readonly worker: Worker) {}

  static async ouvrir(module: WebAssembly.Module): Promise<AtelierCharts> {
    const worker = new Worker(new URL("./generateur-charts.worker.ts", import.meta.url), { type: "module" });
    const atelier = new AtelierCharts(worker);
    await atelier.demander({ type: "ouvrir", module });
    return atelier;
  }

  /** Le Stem stéréo à 48 kHz de la Lane `lane`. Les canaux sont transférés : vides au retour. */
  async ajouterStem(lane: number, gauche: Float32Array<ArrayBuffer>, droite: Float32Array<ArrayBuffer>): Promise<void> {
    await this.demander({ type: "stem", lane, gauche, droite }, [...new Set([gauche.buffer, droite.buffer])]);
  }

  /** Au tempo `bpm`, ou à celui détecté dans red. Plusieurs secondes pour un long Mix. */
  async analyser(bpm?: number): Promise<ResultatCharts> {
    return (await this.demander({ type: "analyser", bpm })) as ResultatCharts;
  }

  async changerBpm(bpm: number): Promise<ResultatCharts> {
    return (await this.demander({ type: "changerBpm", bpm })) as ResultatCharts;
  }

  fermer(): void {
    this.worker.terminate();
  }

  private async demander(demande: DemandeCharts, transferts: Transferable[] = []): Promise<ResultatCharts | null> {
    const reponse = await new Promise<ReponseCharts>((resolve) => {
      this.worker.onmessage = (e: MessageEvent<ReponseCharts>) => resolve(e.data);
      this.worker.onerror = (e) => resolve({ erreur: e.message });
      this.worker.postMessage(demande, transferts);
    });
    if ("refus" in reponse) {
      throw new ErreurPage(reponse.refus);
    }
    if ("erreur" in reponse) {
      throw new ErreurJoueur("erreurs.import.charts", { detail: reponse.erreur });
    }
    return reponse.resultat;
  }
}
