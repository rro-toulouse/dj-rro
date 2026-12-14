// Harnais des tests du navigateur pour la calibration (PRD M14, ticket 5), importé dans la page par
// le serveur de dev : les offsets réglés avant le chargement du Mix, puis en cours de Mix, sont
// relus dans le snapshot du moteur, rendu par l'AudioWorklet dans un OfflineAudioContext.

import type { OffsetsUs } from "../src/calibration/offsets";
import { MoteurWeb } from "../src/moteur/moteur-web";
import { fichiersDuMix } from "../src/jeu/mix-golden";

/** Offsets du snapshot, en frames. */
export interface OffsetsLus {
  audio: number;
  video: number;
}

/** Règle `session` (les offsets des réglages) avant le Mix, charge le Mix `dossier` (sous /golden/), rend 0,1 s, puis
 * règle `enCours` par MoteurWeb.setOffsets et rend encore 0,1 s. Rend les offsets du snapshot
 * après chacune des deux moitiés. */
export async function offsetsDuMoteur(
  dossier: string,
  session: OffsetsUs,
  enCours: OffsetsUs,
): Promise<{ auChargement: OffsetsLus; apresReglage: OffsetsLus }> {
  const contexte = new OfflineAudioContext({ numberOfChannels: 2, length: 9_600, sampleRate: 48_000 });
  const moteur = await MoteurWeb.creer("/rro_web.wasm", contexte);
  moteur.setOffsets(session);
  await moteur.loadMix(await fichiersDuMix(dossier), 0);

  const lire = (): OffsetsLus => {
    const snap = moteur.snapshot();
    if (snap === null) {
      throw new Error("snapshot illisible");
    }
    return { audio: snap.audioOffset, video: snap.videoOffset };
  };
  let auChargement: OffsetsLus | null = null;
  void contexte.suspend(0.1).then(async () => {
    auChargement = lire();
    moteur.setOffsets(enCours);
    await contexte.resume();
  });
  await contexte.startRendering();
  if (auChargement === null) {
    throw new Error("le rendu ne s'est pas suspendu");
  }
  return { auChargement, apresReglage: lire() };
}
