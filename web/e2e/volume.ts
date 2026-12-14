// Harnais des tests du navigateur pour le volume général (PRD M16, ticket 4), importé dans la page
// par le serveur de dev : le Mix joue dans un OfflineAudioContext, et le GainNode placé après
// l'AudioWorklet règle l'amplitude de la sortie.

import { MoteurWeb } from "../src/moteur/moteur-web";
import { fichiersDuMix } from "../src/jeu/mix-golden";

/** Charge le Mix `dossier` (sous /golden/), règle le volume à `volume` %, joue 2,5 s (le Mix se
 * tait ses deux premières secondes) et rend la crête de la sortie, tous canaux confondus. */
export async function creteDuRendu(dossier: string, volume: number): Promise<number> {
  const contexte = new OfflineAudioContext({ numberOfChannels: 2, length: 120_000, sampleRate: 48_000 });
  const moteur = await MoteurWeb.creer("/rro_web.wasm", contexte);
  moteur.setVolume(volume);
  await moteur.loadMix(await fichiersDuMix(dossier), 0);
  await moteur.play();
  const rendu = await contexte.startRendering();
  let crete = 0;
  for (let canal = 0; canal < rendu.numberOfChannels; canal++) {
    for (const echantillon of rendu.getChannelData(canal)) {
      crete = Math.max(crete, Math.abs(echantillon));
    }
  }
  return crete;
}
