// Processeur de l'AudioWorklet (ADR 0014, PRD M12) : une fine couche au-dessus de MoteurWorklet.
// Le thread principal compile le module WASM et crée les SAB, puis les passe en processorOptions :
// l'AudioWorkletGlobalScope n'a ni fetch ni TextDecoder.
//
// Le Mix arrive ensuite par le port (MessageProcesseur) : il est chargé hors de process(), puis le
// MoteurWorklet est créé sur la mémoire définitive. Jusque-là, process() rend du silence.

import type { MessageProcesseur, ReponseProcesseur } from "../moteur/chargement";
import { chargerMix } from "../worklet/chargement";
import { type ExportsRro, MoteurWorklet, type SabsMoteur } from "./moteur-worklet";

/** `processorOptions` du nœud `rro-moteur`. */
export interface OptionsProcesseur {
  module: WebAssembly.Module;
  sabs: SabsMoteur;
}

class ProcesseurRro extends AudioWorkletProcessor {
  private moteur: MoteurWorklet | null = null;
  private actif = true;

  constructor(options: AudioWorkletNodeOptions) {
    super(options);
    const { module, sabs } = options.processorOptions as OptionsProcesseur;
    const ex = new WebAssembly.Instance(module, {}).exports as unknown as ExportsRro;
    const engine = ex.rro_engine_new();
    const repondre = (reponse: ReponseProcesseur) => this.port.postMessage(reponse);
    this.port.onmessage = (e: MessageEvent<MessageProcesseur>) => {
      if (!this.actif) {
        return;
      }
      if (e.data.type === "memoire") {
        repondre({ type: "memoire", octets: ex.memory.buffer.byteLength });
      } else if (e.data.type === "charger") {
        const erreur = chargerMix(ex, engine, e.data.message);
        if (erreur === null) {
          this.moteur = new MoteurWorklet(ex, engine, sabs);
          repondre({ type: "charge" });
        } else {
          repondre({ type: "erreur", texte: erreur });
        }
      } else {
        // Les messages passent entre deux process() : le moteur n'est plus rendu ensuite.
        this.moteur = null;
        this.actif = false;
        ex.rro_engine_free(engine);
      }
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const sortie = outputs[0];
    if (this.moteur !== null && sortie.length >= 2) {
      this.moteur.process(sortie[0], sortie[1]);
    }
    return this.actif;
  }
}

registerProcessor("rro-moteur", ProcesseurRro);
