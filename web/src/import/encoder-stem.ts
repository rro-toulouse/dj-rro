// L'encodage d'un Stem entier, hors du thread principal (#10).

import { ErreurJoueur } from "../i18n/erreurs";
import { encodageOpusPossible } from "./encodeur-opus";
import type { DemandeEncodage, ReponseEncodage } from "./encodeur-opus.worker";

/**
 * Encode un Stem stéréo à 48 kHz en Opus et rend son fichier `.opus`, de la même durée à la frame
 * près. Les canaux sont transférés au Worker, sans copie : ils sont vides au retour. Lève une
 * `ErreurJoueur` si le navigateur n'encode pas l'Opus (les canaux sont alors intacts), ou si
 * l'encodage échoue.
 */
export async function encoderStem(gauche: Float32Array<ArrayBuffer>, droite: Float32Array<ArrayBuffer>): Promise<Blob> {
  if (!(await encodageOpusPossible())) {
    throw new ErreurJoueur("erreurs.import.opusImpossible");
  }
  const worker = new Worker(new URL("./encodeur-opus.worker.ts", import.meta.url), { type: "module" });
  try {
    const reponse = await new Promise<ReponseEncodage>((resolve) => {
      worker.onmessage = (e: MessageEvent<ReponseEncodage>) => resolve(e.data);
      worker.onerror = (e) => resolve({ erreur: e.message });
      const demande: DemandeEncodage = { gauche, droite };
      worker.postMessage(demande, [...new Set([gauche.buffer, droite.buffer])]);
    });
    if ("erreur" in reponse) {
      throw new ErreurJoueur("erreurs.import.encodage", { detail: reponse.erreur });
    }
    return reponse.fichier;
  } finally {
    worker.terminate();
  }
}
