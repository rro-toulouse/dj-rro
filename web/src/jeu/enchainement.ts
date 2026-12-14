// L'enchaînement des Parties d'une Playlist (PRD M17, ticket 7) : une Partie par Mix, dans l'ordre,
// à la Difficulté choisie au lancement. À la fin de chacune, l'écran intermédiaire montre son score
// et le cumul ; « Suivant » passe à la suivante. Chaque Partie reste une Partie ordinaire : le jeu
// garde son score. Le Passage de Playlist n'existe que si toutes les Parties sont finies.

import type { PassagePlaylist } from "../sauvegarde/stockage";
import type { DemandePartie } from "./ecran-bibliotheque";
import type { LancementPlaylist } from "./ecran-playlists";

/** L'écran intermédiaire. */
export interface VueEnchainement {
  nom: string;
  /** « 2 / 3 » : la Partie en cours sur le nombre de Parties. */
  rang: string;
  /** Le score de la Partie en cours une fois finie, `null` avant. */
  score: number | null;
  /** La somme des scores des Parties finies. */
  cumul: number;
  /** La Partie en cours est finie et une autre la suit. */
  suivant: boolean;
  /** Toutes les Parties sont finies. */
  termine: boolean;
}

export class EnchainementPlaylist {
  private index = 0;
  /** Les Parties finies : leur identifiant et leur score, dans l'ordre. */
  private readonly finies: { partie: string; score: number }[] = [];

  constructor(readonly lancement: LancementPlaylist) {}

  /** La Partie en cours. */
  get partie(): DemandePartie {
    return this.lancement.parties[this.index];
  }

  private get couranteFinie(): boolean {
    return this.finies.length > this.index;
  }

  /** La Partie en cours est finie, avec l'identifiant `partie` et le score `score`. */
  finie(partie: string, score: number): void {
    if (!this.couranteFinie) {
      this.finies.push({ partie, score });
    }
  }

  /** Passe à la Partie suivante, une fois celle en cours finie ; `null` s'il n'y en a pas. */
  suivante(): DemandePartie | null {
    if (!this.couranteFinie || this.index + 1 >= this.lancement.parties.length) {
      return null;
    }
    this.index++;
    return this.partie;
  }

  /** Le Passage de Playlist d'identifiant `id`, si toutes les Parties sont finies. */
  passage(id: string, finiLe: number): PassagePlaylist | null {
    if (this.finies.length < this.lancement.parties.length) {
      return null;
    }
    return {
      id,
      playlist: this.lancement.playlist,
      difficulte: this.lancement.nomDifficulte,
      parties: this.finies.map((f) => f.partie),
      total: this.cumul,
      finiLe,
    };
  }

  private get cumul(): number {
    return this.finies.reduce((somme, f) => somme + f.score, 0);
  }

  vue(): VueEnchainement {
    const n = this.lancement.parties.length;
    const finie = this.couranteFinie;
    return {
      nom: this.lancement.nom,
      rang: `${this.index + 1} / ${n}`,
      score: finie ? this.finies[this.index].score : null,
      cumul: this.cumul,
      suivant: finie && this.index + 1 < n,
      termine: this.finies.length === n,
    };
  }
}
