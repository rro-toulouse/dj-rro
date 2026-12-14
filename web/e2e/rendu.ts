// Harnais des tests du navigateur (PRD M12, ticket 5), importé dans la page par le serveur de dev :
// rend un scénario golden par l'AudioWorklet, dans un OfflineAudioContext à 48 kHz.

import { fichiersDuMix } from "../src/jeu/mix-golden";
import { MoteurWeb } from "../src/moteur/moteur-web";

export interface ScenarioGolden {
  /** Dossier du Mix sous /golden/, terminé par `/`. */
  mix: string;
  difficulte: number;
  /** Messages des commandes du script (messagesDuScript), 8 mots chacun. */
  commandes: number[];
  /** Durée du golden, en frames. */
  frames: number;
}

export interface RenduGolden {
  /** PCM stéréo entrelacé, float 32 bits, en base64. */
  pcm: string;
  /** Commandes que la file a refusées. */
  refusees: number;
  /** Taille de la mémoire du WASM avant le rendu, et à son dernier bloc. */
  memoireAvant: number;
  memoireApres: number;
}

export async function rendreGolden(s: ScenarioGolden): Promise<RenduGolden> {
  const contexte = new OfflineAudioContext({ numberOfChannels: 2, length: s.frames, sampleRate: 48_000 });
  const moteur = await MoteurWeb.creer("/rro_web.wasm", contexte);
  await moteur.loadMix(await fichiersDuMix(s.mix), s.difficulte);
  const refusees = moteur.envoyerMessages(Int32Array.from(s.commandes));
  const memoireAvant = await moteur.memoireWasm();
  // Suspendu au dernier bloc : la mémoire est relue après tout le rendu, ou presque.
  let memoireApres = -1;
  void contexte.suspend((s.frames - 128) / 48_000).then(async () => {
    memoireApres = await moteur.memoireWasm();
    await contexte.resume();
  });
  const rendu = await contexte.startRendering();

  const gauche = rendu.getChannelData(0);
  const droite = rendu.getChannelData(1);
  const pcm = new Float32Array(s.frames * 2);
  for (let i = 0; i < s.frames; i++) {
    pcm[2 * i] = gauche[i];
    pcm[2 * i + 1] = droite[i];
  }
  const octets = new Uint8Array(pcm.buffer);
  let binaire = "";
  for (let i = 0; i < octets.length; i += 0x8000) {
    binaire += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  }
  return { pcm: btoa(binaire), refusees, memoireAvant, memoireApres };
}
