// Ce que la Bibliothèque exige du navigateur (ADR 0016 : Chrome et Edge récents ; ailleurs, le jeu dit
// ce qui lui manque). Sans l'un des deux, un Mix ne s'installe pas ou ne se joue pas : mieux vaut le
// dire avant de le télécharger.

import { ErreurAffichable } from "../i18n/erreurs";

/** Le navigateur est trop ancien pour garder et jouer un Mix. */
export class ErreurNavigateur extends ErreurAffichable {
  constructor() {
    super("erreurs.navigateur.tropAncien", {});
    this.name = "ErreurNavigateur";
  }
}

export interface CapacitesNavigateur {
  /** Écrire un fichier de l'OPFS depuis la page : absent de Safari avant la version 26. */
  ecritOpfs(): boolean;
  /** Lire un Stem Ogg Opus : absent de Safari avant la version 18.4. */
  litOggOpus(): boolean;
}

const CAPACITES: CapacitesNavigateur = {
  ecritOpfs: () => typeof FileSystemFileHandle !== "undefined" && "createWritable" in FileSystemFileHandle.prototype,
  litOggOpus: () => document.createElement("audio").canPlayType('audio/ogg; codecs="opus"') !== "",
};

/** Lève une `ErreurNavigateur` si le navigateur ne peut pas garder ou jouer un Mix. */
export function exigerNavigateur(capacites: CapacitesNavigateur = CAPACITES): void {
  if (!capacites.ecritOpfs() || !capacites.litOggOpus()) {
    throw new ErreurNavigateur();
  }
}
