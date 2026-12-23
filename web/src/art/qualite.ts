// Ce que le jeu lâche sur une machine lente (ADR 0022) : quand les frames durent trop, il descend d'une
// étape, dans l'ordre d'ETAPES. Une netteté forcée ne baisse jamais ; les effets, si. La baisse est
// définitive jusqu'au rechargement de la page : remonter ferait osciller le rendu.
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

export class Qualite {
  private rendu: Rendu;
  private readonly etapes: readonly Partial<Rendu>[];
  private faites = 0;
  private frames = 0;
  private lentes = 0;

  /** `forcee` : la netteté imposée ; `null` : la meilleure que la machine tient. */
  constructor(forcee: Nettete | null = null) {
    this.rendu = forcee === null ? COMPLET : { ...COMPLET, nettete: forcee };
    this.etapes = forcee === null ? ETAPES : ETAPES.filter((e) => e.nettete === undefined);
  }

  get nettete(): Nettete {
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
    return { faites: this.faites, total: this.etapes.length };
  }

  /** Une frame de `ms` millisecondes ; vrai quand le jeu vient de descendre d'une étape. */
  mesurer(ms: number): boolean {
    if (ms >= HORS_JEU_MS || this.faites === this.etapes.length) {
      return false;
    }
    this.lentes += ms > LENTE_MS ? 1 : 0;
    if (++this.frames < FENETRE) {
      return false;
    }
    const baisse = this.lentes >= TROP;
    this.frames = 0;
    this.lentes = 0;
    if (baisse) {
      this.rendu = { ...this.rendu, ...this.etapes[this.faites++] };
    }
    return baisse;
  }
}
