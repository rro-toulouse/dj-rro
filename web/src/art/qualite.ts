// Ce que le jeu lâche sur une machine lente (ADR 0022) : quand les frames durent trop, il descend d'une
// étape, dans l'ordre d'ETAPES. Une netteté forcée ne baisse jamais : ses étapes sont sautées. Après une
// Partie finie sans baisse, il remonte d'une étape ; s'il la reperd dès la Partie suivante, il ne remonte plus
// jusqu'au rechargement de la page : pas d'oscillation. L'étape atteinte se garde d'une visite à l'autre.
//
// La mesure est la durée des frames, pas le temps du GPU : une carte qui tient 60 images par seconde
// au ralenti ne fait rien baisser.

import type { Nettete } from "./nettete";

/** Une frame plus longue est lente, en ms : au-delà d'une image ratée à 60 Hz, avec de la marge. */
const LENTE_MS = 20;
/** À partir de là, l'intervalle n'est pas une frame (onglet caché, écran sans rendu) : ignoré. Sans carte
 * graphique, une vraie frame dépasse 250 ms. */
const HORS_JEU_MS = 1000;
/** Frames d'une fenêtre de mesure, et frames lentes à partir desquelles le jeu descend d'une étape. */
const FENETRE = 60;
const TROP = 15;

/** Ce que la machine tient. */
interface Rendu {
  /** Le lissage des bords du Highway. */
  nettete: Nettete;
  /** La traînée des Fils reste d'une frame à l'autre. */
  remanence: boolean;
  /** La résolution du bloom, en part de sa résolution normale. */
  echelle: number;
  /** Les ondes du Signal se dessinent à l'horizon. */
  signal: boolean;
}

const COMPLET: Rendu = { nettete: "haute", remanence: true, echelle: 1, signal: true };

/** Ce que chaque étape change, de la première lâchée à la dernière. */
const ETAPES: readonly Partial<Rendu>[] = [
  { nettete: "moyenne" },
  { remanence: false },
  { echelle: 0.5 },
  { echelle: 0.25 },
  { nettete: "basse" },
  { signal: false },
];

/** Ce que la machine tient à chaque étape, d'en haut (aucune descendue) jusqu'en bas. */
const RENDUS = ETAPES.reduce<Rendu[]>((rendus, etape) => [...rendus, { ...rendus[rendus.length - 1], ...etape }], [COMPLET]);

/** Où se garde l'étape atteinte : le nombre d'étapes d'ETAPES descendues. */
export interface MemoireEtape {
  /** L'étape gardée ; 0, tout en haut, s'il n'y en a pas de lisible. */
  lire(): number;
  garder(etape: number): void;
}

const CLE_ETAPE = "dj-rro.etapeQualite";

/** Dans `localStorage`, hors de l'export de la sauvegarde : l'étape décrit la machine, pas une préférence
 * (ADR 0017). Un `localStorage` absent ou refusé ne garde rien. */
export const etapeDuNavigateur: MemoireEtape = {
  lire() {
    try {
      const etape = Number(localStorage.getItem(CLE_ETAPE));
      return Number.isInteger(etape) && etape >= 0 && etape <= ETAPES.length ? etape : 0;
    } catch {
      return 0;
    }
  },
  garder(etape) {
    try {
      localStorage.setItem(CLE_ETAPE, String(etape));
    } catch {
      // La prochaine visite repartira d'en haut.
    }
  },
};

export class Qualite {
  /** Le rang de la prochaine étape d'ETAPES : celles d'avant sont descendues. */
  private rang: number;
  private frames = 0;
  private lentes = 0;
  /** Une fenêtre de la Partie en cours a été trop lente. */
  private ralentie = false;
  /** L'étape vient d'être regagnée : aucune Partie finie ne l'a encore tenue. */
  private essai = false;
  /** Une étape regagnée s'est aussitôt reperdue : plus de remontée. */
  private bloquee = false;

  /** `forcee` : la netteté imposée ; `null` : la meilleure que la machine tient. Sans `memoire`, l'étape
   * atteinte ne se lit ni ne se garde. */
  constructor(
    private forcee: Nettete | null = null,
    private readonly memoire: MemoireEtape | null = null,
  ) {
    this.rang = memoire?.lire() ?? 0;
  }

  /** Ce que la machine tient, netteté forcée ou non. */
  private get rendu(): Rendu {
    return RENDUS[this.rang];
  }

  /** Impose une netteté, ou la rend au jeu (`null`). Les étapes déjà descendues le restent. */
  forcer(forcee: Nettete | null): void {
    if (forcee === this.forcee) {
      return;
    }
    this.forcee = forcee;
    this.viderMesure();
  }

  /** Une Partie commence. */
  commencer(): void {
    this.viderMesure();
    this.ralentie = false;
  }

  /** La Partie est finie, jouée jusqu'au bout ; vrai quand le jeu vient de remonter d'une étape. */
  finir(): boolean {
    if (this.ralentie) {
      return false;
    }
    this.essai = false;
    const rang = this.bloquee ? -1 : this.derniere();
    if (rang < 0) {
      return false;
    }
    this.essai = true;
    this.aller(rang);
    return true;
  }

  get nettete(): Nettete {
    return this.forcee ?? this.rendu.nettete;
  }

  /** La netteté que la machine tient, celle du jeu quand rien ne la force. */
  get netteteAuto(): Nettete {
    return this.rendu.nettete;
  }

  get remanence(): boolean {
    return this.rendu.remanence;
  }

  get echelle(): number {
    return this.rendu.echelle;
  }

  get signal(): boolean {
    return this.rendu.signal;
  }

  /** Les étapes descendues, sur celles qui peuvent l'être. */
  get baisses(): { faites: number; total: number } {
    const possibles = ETAPES.map((_, rang) => rang).filter((rang) => this.possible(rang));
    return { faites: possibles.filter((rang) => rang < this.rang).length, total: possibles.length };
  }

  /** Une frame de `ms` millisecondes ; vrai quand le jeu vient de descendre d'une étape. */
  mesurer(ms: number): boolean {
    if (ms >= HORS_JEU_MS) {
      return false;
    }
    this.lentes += ms > LENTE_MS ? 1 : 0;
    if (++this.frames < FENETRE) {
      return false;
    }
    const lente = this.lentes >= TROP;
    this.viderMesure();
    if (!lente) {
      return false;
    }
    // Même tout en bas, où plus rien ne se lâche : la Partie n'est pas de celles qui font remonter.
    this.ralentie = true;
    const rang = this.prochaine();
    if (rang === ETAPES.length) {
      return false;
    }
    this.bloquee ||= this.essai;
    this.aller(rang + 1);
    return true;
  }

  private viderMesure(): void {
    this.frames = 0;
    this.lentes = 0;
  }

  private aller(rang: number): void {
    this.rang = rang;
    this.memoire?.garder(rang);
  }

  /** Une étape de netteté est sans effet quand le joueur l'a forcée. */
  private possible(rang: number): boolean {
    return this.forcee === null || ETAPES[rang].nettete === undefined;
  }

  /** Le rang de la dernière étape descendue, à regagner ; −1 s'il n'y en a pas. */
  private derniere(): number {
    let rang = this.rang - 1;
    while (rang >= 0 && !this.possible(rang)) {
      rang--;
    }
    return rang;
  }

  /** Le rang de la prochaine étape à descendre ; après la dernière, ETAPES.length. */
  private prochaine(): number {
    let rang = this.rang;
    while (rang < ETAPES.length && !this.possible(rang)) {
      rang++;
    }
    return rang;
  }
}
