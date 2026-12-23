// L'enchaînement des Parties d'une Playlist (PRD M17, ticket 7) : une Partie par Mix, dans l'ordre,
// à la Difficulté choisie au lancement. À la fin de chacune, l'écran de transition annonce le Mix
// suivant, avec le score du Mix fini et le cumul, pendant que la Partie suivante se charge ; elle part
// d'elle-même. Après la dernière, le récapitulatif montre le total et le score de chaque Mix, puis une
// page par Mix. Chaque Partie reste une Partie ordinaire : le jeu garde son score. Le Passage de
// Playlist n'existe que si toutes les Parties sont finies.

import type { PassagePlaylist } from "../sauvegarde/stockage";
import type { DemandePartie } from "./ecran-bibliotheque";
import type { LancementPlaylist } from "./ecran-playlists";
import { POINTS_COURBE, type VueBilan } from "./hud";

/** Ce que laisse une Partie finie de la Playlist. */
export interface PartieFinie {
  /** L'identifiant de la Partie. */
  partie: string;
  bilan: VueBilan;
  /** La montée de son score. */
  courbe: readonly number[];
}

/** Le récapitulatif de la Playlist, une fois toutes ses Parties finies. */
export interface VueRecapitulatif {
  /** 0 : le total ; ensuite, une page par Mix. */
  page: number;
  pages: number;
  mixes: { titre: string; score: number }[];
  /** Le Mix de la page, `null` sur celle du total. */
  detail: { rang: string; titre: string; bilan: VueBilan } | null;
}

export interface VueEnchainement {
  nom: string;
  /** « 2 / 3 » : la Partie en cours sur le nombre de Parties. */
  rang: string;
  /** Le Mix de la Partie en cours, ou qui se charge. */
  titre: string;
  artiste: string;
  /** Le score de la dernière Partie finie, `null` avant. */
  dernier: number | null;
  /** La somme des scores des Parties finies. */
  cumul: number;
  recapitulatif: VueRecapitulatif | null;
}

export class EnchainementPlaylist {
  private index = 0;
  /** Les Parties finies, dans l'ordre. */
  private readonly finies: PartieFinie[] = [];
  private page = 0;
  private courbeTotale: readonly number[] | null = null;

  constructor(readonly lancement: LancementPlaylist) {}

  /** La Partie en cours. */
  get partie(): DemandePartie {
    return this.lancement.parties[this.index];
  }

  private get terminee(): boolean {
    return this.finies.length === this.lancement.parties.length;
  }

  /** La Partie en cours est finie. */
  finie(partie: PartieFinie): void {
    if (this.finies.length === this.index) {
      this.finies.push(partie);
    }
  }

  /** Passe à la Partie suivante, une fois celle en cours finie ; `null` s'il n'y en a pas. */
  suivante(): DemandePartie | null {
    if (this.finies.length === this.index || this.index + 1 >= this.lancement.parties.length) {
      return null;
    }
    this.index++;
    return this.partie;
  }

  /** Le Passage de Playlist d'identifiant `id`, si toutes les Parties sont finies. */
  passage(id: string, finiLe: number): PassagePlaylist | null {
    if (!this.terminee) {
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
    return this.finies.reduce((somme, f) => somme + f.bilan.score, 0);
  }

  /** La page suivante du récapitulatif, ou la précédente (`-1`). */
  tournerPage(pas: 1 | -1): void {
    this.page = Math.max(0, Math.min(this.finies.length, this.page + pas));
  }

  /** La courbe de la page du récapitulatif : la montée du total, ou celle du score d'un Mix. */
  get courbe(): readonly number[] {
    return this.page > 0 ? this.finies[this.page - 1].courbe : (this.courbeTotale ??= this.monteeDuTotal());
  }

  /** Les courbes des Parties bout à bout, réduites pour ne pas dépasser de beaucoup celle d'une seule. */
  private monteeDuTotal(): number[] {
    const montee: number[] = [];
    let avant = 0;
    for (const { bilan, courbe } of this.finies) {
      const pas = Math.max(1, Math.ceil((courbe.length * this.finies.length) / POINTS_COURBE));
      for (let i = 0; i < courbe.length; i += pas) {
        montee.push(avant + courbe[i]);
      }
      avant += bilan.score;
      montee.push(avant);
    }
    return montee;
  }

  vue(): VueEnchainement {
    const { titre, artiste } = this.partie;
    return {
      nom: this.lancement.nom,
      rang: this.rang(this.index),
      titre,
      artiste,
      dernier: this.finies.at(-1)?.bilan.score ?? null,
      cumul: this.cumul,
      recapitulatif: this.terminee ? this.recapitulatif() : null,
    };
  }

  private recapitulatif(): VueRecapitulatif {
    const { parties } = this.lancement;
    const i = this.page - 1;
    return {
      page: this.page,
      pages: parties.length + 1,
      mixes: this.finies.map((f, n) => ({ titre: parties[n].titre, score: f.bilan.score })),
      detail: i < 0 ? null : { rang: this.rang(i), titre: parties[i].titre, bilan: this.finies[i].bilan },
    };
  }

  private rang(i: number): string {
    return `${i + 1} / ${this.lancement.parties.length}`;
  }
}
