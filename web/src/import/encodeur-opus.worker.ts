// Le Web Worker de `encoderStem` : un Stem entier entre, son fichier `.opus` sort.

import { EncodeurOpus } from "./encodeur-opus";

/** Ce que reçoit le Worker : les deux canaux du Stem, transférés. */
export interface DemandeEncodage {
  gauche: Float32Array<ArrayBuffer>;
  droite: Float32Array<ArrayBuffer>;
}

export type ReponseEncodage = { fichier: Blob } | { erreur: string };

/** Une seconde par bloc. */
const BLOC = 48_000;

async function encoder({ gauche, droite }: DemandeEncodage): Promise<Blob> {
  const encodeur = new EncodeurOpus();
  for (let i = 0; i < Math.max(gauche.length, droite.length); i += BLOC) {
    await encodeur.ecrire(gauche.subarray(i, i + BLOC), droite.subarray(i, i + BLOC));
  }
  return encodeur.finir();
}

self.onmessage = async (e: MessageEvent<DemandeEncodage>) => {
  const reponse: ReponseEncodage = await encoder(e.data).then(
    (fichier) => ({ fichier }),
    (erreur: unknown) => ({ erreur: erreur instanceof Error ? erreur.message : String(erreur) }),
  );
  self.postMessage(reponse);
};
