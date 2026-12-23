// L'écran des Playlists (PRD M17, ticket 7) : les Playlists du joueur, par nom ; le détail de la
// Playlist choisie, ses Mix dans l'ordre (un Mix peut y figurer deux fois) ; les Difficultés que tous
// ses Mix possèdent, la retenue proposée (difficulte.ts), avec le meilleur total de chacune, tiré des
// Passages de Playlist.
//
// Un Mix importé supprimé reste dans la Playlist, grisé (`absent`) : la Playlist ne se lance pas tant
// qu'il manque. Un Mix livré pas encore téléchargé est à télécharger avant la première Partie.
//
// L'écran ne lit rien lui-même : le jeu lui passe les Playlists, les Passages et les Mix de la
// Bibliothèque (`charger`), et fait les écritures.

import { collateur } from "../i18n/i18n.svelte";
import { DIFFICULTES } from "../moteur/chargement";
import type { ChartBibliotheque, PassagePlaylist, Playlist } from "../sauvegarde/stockage";
import type { DemandePartie } from "./ecran-bibliotheque";
import { difficulteProposee, type MemoireDifficulte, memoireLocale } from "./difficulte";

/** Un Mix de la Bibliothèque : une entrée, ou un Mix livré du manifeste pas encore téléchargé. */
export interface MixDisponible {
  empreinte: string;
  titre: string;
  artiste: string;
  charts: readonly ChartBibliotheque[];
  livre: boolean;
  /** Ses fichiers sont dans l'OPFS. */
  telecharge: boolean;
}

/** Un Mix de la Playlist choisie. */
export interface MixPlaylist {
  /** Sa place dans la Playlist, à partir de 0. */
  place: number;
  empreinte: string;
  /** Vide pour un Mix absent : l'écran le nomme par le début de son Empreinte. */
  titre: string;
  artiste: string;
  /** Un Mix importé supprimé depuis : grisé, il empêche le lancement. */
  absent: boolean;
  /** Un Mix livré pas encore téléchargé. */
  aTelecharger: boolean;
}

export interface DifficultePlaylist {
  /** 1 à 5 : Beginner à Expert. */
  code: number;
  nom: string;
  /** Le meilleur total des Passages de la Playlist à cette Difficulté, `null` sans Passage. */
  meilleurTotal: number | null;
}

export interface VuePlaylists {
  playlists: { id: string; nom: string; nombre: number }[];
  choisie: { id: string; nom: string; mix: MixPlaylist[]; difficultes: DifficultePlaylist[] } | null;
  difficulte: number | null;
  /** Les Mix de la Bibliothèque, par titre. */
  aAjouter: { empreinte: string; titre: string }[];
  lancer: boolean;
  /** La Playlist dont la suppression attend confirmation. */
  suppression: { id: string; nom: string } | null;
}

/** Ce qu'il faut pour jouer une Playlist. */
export interface LancementPlaylist {
  playlist: string;
  nom: string;
  /** 1 à 5 : Beginner à Expert. */
  difficulte: number;
  /** Le nom de la Difficulté, celui des Passages de Playlist. */
  nomDifficulte: string;
  /** Une Partie par Mix, dans l'ordre. */
  parties: DemandePartie[];
  /** Les Empreintes des Mix livrés à télécharger avant la première Partie, chacune une fois. */
  aTelecharger: string[];
}

/** Comparaison des noms, des titres et des artistes dans la langue de l'interface. */
const comparer = (a: string, b: string) => collateur().compare(a, b);

const nomDifficulte = (code: number) => {
  const n = DIFFICULTES[code - 1];
  return n[0].toUpperCase() + n.slice(1);
};

const code = (difficulte: string) => DIFFICULTES.indexOf(difficulte as (typeof DIFFICULTES)[number]) + 1;

export class EcranPlaylists {
  private playlists: Playlist[] = [];
  private passages: readonly PassagePlaylist[] = [];
  private mixes = new Map<string, MixDisponible>();
  private choisie: Playlist | null = null;
  private suppression: Playlist | null = null;

  constructor(private readonly memoire: MemoireDifficulte = memoireLocale()) {}

  /** La Difficulté proposée pour la Playlist choisie. */
  private get difficulte(): number | null {
    return difficulteProposee(this.codesCommuns(), this.memoire.difficulte);
  }

  /** Les Playlists, tous les Passages et les Mix de la Bibliothèque ; la Playlist choisie le reste si elle y est encore. */
  charger(playlists: readonly Playlist[], passages: readonly PassagePlaylist[], mixes: readonly MixDisponible[]): void {
    this.playlists = [...playlists].sort((a, b) => comparer(a.nom, b.nom) || a.creeeLe - b.creeeLe);
    this.passages = passages;
    this.mixes = new Map(mixes.map((m) => [m.empreinte, m]));
    this.choisie = this.choisie && (this.playlist(this.choisie.id) ?? null);
    this.suppression = this.suppression && (this.playlist(this.suppression.id) ?? null);
  }

  /** Choisit la Playlist `id`, à la Difficulté retenue ou à la commune la plus proche. */
  choisir(id: string): void {
    const playlist = this.playlist(id);
    if (playlist) {
      this.choisie = playlist;
    }
  }

  choisirDifficulte(code: number): void {
    if (this.codesCommuns().includes(code)) {
      this.memoire.retenir(code);
    }
  }

  demanderSuppression(id: string): void {
    this.suppression = this.playlist(id) ?? null;
  }

  annulerSuppression(): void {
    this.suppression = null;
  }

  /** L'identifiant de la Playlist à supprimer, une fois confirmée, ou `null` sans demande en cours. */
  confirmerSuppression(): string | null {
    const id = this.suppression?.id ?? null;
    this.suppression = null;
    return id;
  }

  /** De quoi jouer la Playlist choisie, ou `null` si elle est vide, si un Mix manque ou sans Difficulté commune. */
  lancement(): LancementPlaylist | null {
    const p = this.choisie;
    const difficulte = this.difficulte;
    if (!p || p.mix.length === 0 || difficulte === null) {
      return null;
    }
    const nom = DIFFICULTES[difficulte - 1];
    const parties: DemandePartie[] = [];
    const aTelecharger = new Set<string>();
    for (const empreinte of p.mix) {
      const m = this.mixes.get(empreinte);
      const chart = m?.charts.find((c) => c.difficulte === nom);
      if (!m || !chart) {
        return null;
      }
      parties.push({ empreinte, titre: m.titre, artiste: m.artiste, difficulte, empreinteChart: chart.empreinteChart });
      if (!m.telecharge) {
        aTelecharger.add(empreinte);
      }
    }
    return { playlist: p.id, nom: p.nom, difficulte, nomDifficulte: nom, parties, aTelecharger: [...aTelecharger] };
  }

  vue(): VuePlaylists {
    const p = this.choisie;
    const meilleurs = new Map<string, number>();
    for (const passage of this.passages) {
      if (passage.playlist === p?.id) {
        meilleurs.set(passage.difficulte, Math.max(passage.total, meilleurs.get(passage.difficulte) ?? -Infinity));
      }
    }
    return {
      playlists: this.playlists.map((l) => ({ id: l.id, nom: l.nom, nombre: l.mix.length })),
      choisie: p && {
        id: p.id,
        nom: p.nom,
        mix: p.mix.map((empreinte, place) => {
          const m = this.mixes.get(empreinte);
          return {
            place,
            empreinte,
            titre: m?.titre ?? "",
            artiste: m?.artiste ?? "",
            absent: !m,
            aTelecharger: m !== undefined && !m.telecharge,
          };
        }),
        difficultes: this.codesCommuns().map((c) => ({
          code: c,
          nom: nomDifficulte(c),
          meilleurTotal: meilleurs.get(DIFFICULTES[c - 1]) ?? null,
        })),
      },
      difficulte: this.difficulte,
      aAjouter: [...this.mixes.values()]
        .sort((a, b) => comparer(a.titre, b.titre) || comparer(a.artiste, b.artiste))
        .map((m) => ({ empreinte: m.empreinte, titre: m.titre })),
      lancer: this.lancement() !== null,
      suppression: this.suppression && { id: this.suppression.id, nom: this.suppression.nom },
    };
  }

  /** Les Difficultés que tous les Mix de la Playlist choisie possèdent, de la plus facile à la plus difficile ; aucune si un Mix manque. */
  private codesCommuns(): number[] {
    const p = this.choisie;
    if (!p || p.mix.length === 0) {
      return [];
    }
    let communs: number[] | null = null;
    for (const empreinte of p.mix) {
      const m = this.mixes.get(empreinte);
      if (!m) {
        return [];
      }
      const codes = m.charts.map((c) => code(c.difficulte)).filter((c) => c > 0);
      communs = communs === null ? codes : communs.filter((c) => codes.includes(c));
    }
    return [...new Set(communs)].sort((a, b) => a - b);
  }

  private playlist(id: string): Playlist | undefined {
    return this.playlists.find((l) => l.id === id);
  }
}
