// La vérification d'un Import avant l'ajout (#12) : le titre et l'artiste saisis, le BPM corrigé,
// l'écoute au métronome. La vue est dans Verification.svelte.

import type { ResultatImport } from "../bibliotheque/bibliotheque";
import type { ImportPrepare } from "./importer-stems";

export interface VueVerification {
  titre: string;
  artiste: string;
  bpm: number;
  tempoInstable: boolean;
  tempoIntrouvable: boolean;
  /** Régénération des Charts d'un Mix (#13) : l'ajout le remplace. */
  remplacement: boolean;
  ecoute: boolean;
  /** Les Charts se régénèrent. */
  occupe: boolean;
}

export class VerificationImport {
  private titre: string;
  private artiste: string;
  private occupe = false;
  private arretEcoute: (() => void) | null = null;

  constructor(
    private readonly pret: ImportPrepare,
    /** Joue l'extrait au métronome du Chart, et rend de quoi l'arrêter. */
    private readonly jouer: (extrait: ImportPrepare["extrait"], chart: string) => () => void,
  ) {
    this.titre = pret.titre;
    this.artiste = pret.artiste;
  }

  vue(): VueVerification {
    return {
      titre: this.titre,
      artiste: this.artiste,
      bpm: Math.round(this.pret.bpm * 100) / 100,
      tempoInstable: this.pret.tempoInstable,
      tempoIntrouvable: this.pret.tempoIntrouvable,
      remplacement: this.pret.remplacement,
      ecoute: this.arretEcoute !== null,
      occupe: this.occupe,
    };
  }

  saisirTitre(titre: string): void {
    this.titre = titre;
  }

  saisirArtiste(artiste: string): void {
    this.artiste = artiste;
  }

  /** Régénère les Charts. Un BPM refusé lève une erreur et laisse l'ancien. */
  async changerBpm(bpm: number): Promise<void> {
    if (this.occupe) return;
    this.arreter();
    this.occupe = true;
    try {
      await this.pret.changerBpm(bpm);
    } finally {
      this.occupe = false;
    }
  }

  ecouter(): void {
    this.arreter();
    this.arretEcoute = this.jouer(this.pret.extrait, this.pret.chart);
  }

  arreter(): void {
    this.arretEcoute?.();
    this.arretEcoute = null;
  }

  ajouter(): Promise<ResultatImport> {
    this.arreter();
    return this.pret.ajouter(this.titre.trim(), this.artiste.trim());
  }

  annuler(): void {
    this.arreter();
    this.pret.annuler();
  }
}
