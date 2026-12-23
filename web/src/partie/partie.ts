// Une Partie (PRD M13, ticket 3 ; ADR 0015 amendé) : le Judge de rro_page.wasm branché sur le
// moteur de l'AudioWorklet, sur le thread principal. Le rôle de GameSession en C#.
//
// À chaque tick (une frame, par requestAnimationFrame en jeu) : la file des Engine Events est vidée,
// la Song Position est lue dans le snapshot, le Judge juge, puis ses commandes de rewind et
// d'Euphoria repartent au moteur (ADR 0008). La Partie gère la pause, la reprise et la fin, et se
// met en pause quand l'onglet passe en arrière-plan : rAF s'y arrête, l'audio non, et des Notes
// passeraient sans être jugées.
//
// Ordre de lecture : un bloc rendu entre le vidage de la file et la lecture du snapshot donne une
// Song Position un peu en avance sur les Engine Events lus (un bloc, 128 frames). Ses Engine Events
// sont jugés au tick suivant. Lire le snapshot d'abord ferait pire : un RewindDone vidé après lui
// serait suivi d'une Song Position d'avant le Rewind, qui ferait manquer les Notes rejouées.

import type { Snapshot } from "../moteur/etat";
import * as F from "../moteur/format";
import type { DonneesEnregistrement } from "./enregistrement";
import * as P from "./format";

/** Jugement d'une Note, ou appui en trop (`note` −1). Positions en frames. */
export interface Resultat {
  /** RESULT_* */
  kind: number;
  note: number;
  position: number;
  offset: number;
}

/** Commande du Judge pour le moteur : CMD_EUPHORIA (`word` 1 l'active, 0 la coupe) ou CMD_REWIND. */
export interface CommandeJuge {
  kind: number;
  word: number;
}

/** État du Judge après un jugement. */
export interface EtatJuge {
  score: number;
  streak: number;
  multiplier: number;
  euphoriaSegments: number;
  euphoriaActive: boolean;
  rewindCharges: number;
  replaying: boolean;
  /** Jugements qui n'ont pas tenu dans le tampon de la façade, depuis la création. */
  resultatsJetes: number;
  /** La plus longue série de la Partie, tenue par le Judge. */
  meilleurStreak: number;
  /** L'Euphoria Phrase en cours : `PHRASE_HORS`, `PHRASE_EN_COURS` ou `PHRASE_RATEE` (ratée dès son
   * premier Miss), de `partie/format.ts`. */
  euphoriaPhrase: number;
  /** Temps restants de l'Euphoria en cours, 0 sans Euphoria. */
  euphoriaTemps: number;
}

export interface SortieJuge {
  resultats: Resultat[];
  commandes: CommandeJuge[];
  etat: EtatJuge;
}

/** Le Judge : `JugePage` (rro_page.wasm), ou un faux dans les tests. */
export interface Juge {
  /** Juge les `n` Engine Events (16 octets chacun) au début de `events`, puis clôt ce qui est passé
   * à la Song Position `position`. */
  juger(events: Int32Array, n: number, position: number): SortieJuge;
}

/** Ce que la Partie demande au moteur : `MoteurWeb`, ou un faux dans les tests. */
export interface MoteurDePartie {
  /** Le dernier snapshot, ou `null` pendant une écriture du worklet. */
  snapshot(): Snapshot | null;
  /** Copie au plus `max` Engine Events de la file vers `dest` ; renvoie leur nombre. */
  viderEvenements(dest: Int32Array, max: number): number;
  /** Engine Events jetés par la file du SAB, pleine. */
  evenementsPerdus(): number;
  /** Copie au plus `max` commandes appliquées du journal vers `dest` ; renvoie leur nombre. */
  viderJournal(dest: Int32Array, max: number): number;
  /** Entrées du journal jetées par sa file, pleine. */
  journalPerdus(): number;
  play(): unknown;
  pause(): void;
  euphoria(active: boolean): void;
  rewind(): void;
}

/** Ce qu'a donné un tick, pour le highway et le HUD. */
export interface TickPartie {
  resultats: Resultat[];
  commandes: CommandeJuge[];
  /** Le snapshot du tick, ou le dernier lu. */
  snapshot: Snapshot | null;
  /** Engine Events jetés depuis le tick précédent : le Judge a pu manquer des gestes. */
  nouveauxJetes: number;
  /** La Partie vient de finir, à ce tick. */
  vientDeFinir: boolean;
  /** Temps (Beat) franchis pendant ce tick. */
  temps: number;
}

/** Le document dont la Partie suit la visibilité. */
export interface DocumentVisible {
  readonly hidden: boolean;
  addEventListener(type: "visibilitychange", ecouteur: () => void): void;
  removeEventListener(type: "visibilitychange", ecouteur: () => void): void;
}

export interface OptionsPartie {
  /** Par défaut, `document` s'il existe. */
  document?: DocumentVisible;
  /** Par défaut, ceux de `globalThis`. */
  requestAnimationFrame?: (rappel: FrameRequestCallback) => number;
  cancelAnimationFrame?: (id: number) => void;
  /** Appelé après chaque tick de la boucle de `lancer`. */
  surTick?: (tick: TickPartie) => void;
}

const MOTS_EVENT = P.OCTETS_EVENT / 4;
/** Ticks d'une minute de jeu à 60 images par seconde. */
const TICKS_INITIAUX = 4096;

export class Partie {
  private readonly events = new Int32Array(P.EVENT_CAPACITY * MOTS_EVENT);
  /** Journal des commandes appliquées depuis le début, 8 mots par commande ; agrandi au besoin. */
  private journal_ = new Int32Array(F.JOURNAL_FILE_CAPACITY * F.MOTS_COMMANDE);
  private journalLongueur = 0;
  /** Ticks de l'Enregistrement : Engine Events lus et Song Position passée au Judge ; agrandis au besoin. */
  private evenementsLus = new Uint32Array(TICKS_INITIAUX);
  private positions = new Float64Array(TICKS_INITIAUX);
  private ticks = 0;
  private readonly document: DocumentVisible | undefined;
  private readonly surVisibilite = () => {
    if (this.document?.hidden) {
      this.pause();
    }
  };
  private dernierSnapshot: Snapshot | null = null;
  private dejaJetes = 0;
  private image: number | null = null;
  private enPause_ = false;
  private finie_ = false;
  private etat_: EtatJuge | null = null;

  constructor(
    private readonly moteur: MoteurDePartie,
    private readonly juge: Juge,
    private readonly options: OptionsPartie = {},
  ) {
    this.document = options.document ?? (typeof document === "undefined" ? undefined : document);
    this.document?.addEventListener("visibilitychange", this.surVisibilite);
  }

  get enPause(): boolean {
    return this.enPause_;
  }

  get finie(): boolean {
    return this.finie_;
  }

  /** État du Judge au dernier tick, `null` avant le premier. */
  get etat(): EtatJuge | null {
    return this.etat_;
  }

  /** La Song Position au dernier tick, en frames ; −∞ avant le premier snapshot. */
  get position(): number {
    return this.dernierSnapshot?.songPosition ?? -Infinity;
  }

  /** Engine Events jetés depuis le début : par le moteur, la façade du worklet ou la file. */
  get evenementsJetes(): number {
    return this.dejaJetes;
  }

  /** Les commandes appliquées par le moteur depuis le début, dans l'ordre : 8 mots chacune
   * (`lireCommande`), `at` = Output Clock du bloc qui l'a appliquée. */
  get journal(): Int32Array {
    return this.journal_.subarray(0, this.journalLongueur * F.MOTS_COMMANDE);
  }

  /** `false` dès qu'une entrée du journal a été perdue : la Partie ne se rejoue plus à l'identique. */
  get rejouable(): boolean {
    return this.moteur.journalPerdus() === 0;
  }

  /** Une frame de jeu. Une Partie finie ne lit plus le moteur. */
  tick(): TickPartie {
    if (this.finie_) {
      return { resultats: [], commandes: [], snapshot: this.dernierSnapshot, nouveauxJetes: 0, vientDeFinir: false, temps: 0 };
    }
    const n = this.moteur.viderEvenements(this.events, P.EVENT_CAPACITY);
    this.recueillirJournal();
    const snapshot = this.moteur.snapshot() ?? this.dernierSnapshot;
    this.dernierSnapshot = snapshot;
    const position = snapshot?.songPosition ?? Number.MIN_SAFE_INTEGER;
    this.enregistrerTick(n, position);
    const sortie = this.juge.juger(this.events, n, position);
    this.etat_ = sortie.etat;
    for (const commande of sortie.commandes) {
      if (commande.kind === P.CMD_EUPHORIA) {
        this.moteur.euphoria(commande.word !== 0);
      } else if (commande.kind === P.CMD_REWIND) {
        this.moteur.rewind();
      }
    }
    const jetes = (snapshot?.eventsDropped ?? 0) + this.moteur.evenementsPerdus();
    const nouveauxJetes = Math.max(0, jetes - this.dejaJetes);
    this.dejaJetes = Math.max(this.dejaJetes, jetes);
    this.finie_ = snapshot?.state === F.STATE_ENDED;
    return {
      resultats: sortie.resultats,
      commandes: sortie.commandes,
      snapshot,
      nouveauxJetes,
      vientDeFinir: this.finie_,
      temps: this.compterTemps(n),
    };
  }

  /** Vide la file du journal à la suite de `journal_`, qui garde toujours de quoi la vider. */
  private recueillirJournal(): void {
    const fin = this.journalLongueur * F.MOTS_COMMANDE;
    if (this.journal_.length - fin < F.JOURNAL_FILE_CAPACITY * F.MOTS_COMMANDE) {
      const plus = new Int32Array(this.journal_.length * 2);
      plus.set(this.journal_);
      this.journal_ = plus;
    }
    this.journalLongueur += this.moteur.viderJournal(this.journal_.subarray(fin), F.JOURNAL_FILE_CAPACITY);
  }

  private enregistrerTick(n: number, position: number): void {
    if (this.ticks === this.positions.length) {
      const evenements = new Uint32Array(this.ticks * 2);
      evenements.set(this.evenementsLus);
      this.evenementsLus = evenements;
      const positions = new Float64Array(this.ticks * 2);
      positions.set(this.positions);
      this.positions = positions;
    }
    this.evenementsLus[this.ticks] = n;
    this.positions[this.ticks] = position;
    this.ticks++;
  }

  /** L'Enregistrement de la Partie jusqu'ici : de quoi la rejouer et retrouver son score. */
  enregistrement(): DonneesEnregistrement {
    const snap = this.dernierSnapshot;
    return {
      commandes: this.journal.slice(),
      evenements: this.evenementsLus.slice(0, this.ticks),
      positions: this.positions.slice(0, this.ticks),
      offsets: { audio: snap?.audioOffset ?? 0, video: snap?.videoOffset ?? 0 },
      latence: snap?.outputLatency ?? 0,
      fin: snap?.outputClock ?? 0,
      complet: this.rejouable && this.dejaJetes === 0,
    };
  }

  /** Lance le transport, puis un tick à chaque requestAnimationFrame jusqu'à la fin. */
  lancer(): void {
    this.moteur.play();
    this.planifier();
  }

  pause(): void {
    if (this.enPause_ || this.finie_) {
      return;
    }
    this.enPause_ = true;
    this.moteur.pause();
  }

  reprendre(): void {
    if (!this.enPause_ || this.finie_) {
      return;
    }
    this.enPause_ = false;
    this.moteur.play();
  }

  /** Met en pause ou relance le transport. */
  basculerPause(): void {
    if (this.enPause_) {
      this.reprendre();
    } else {
      this.pause();
    }
  }

  /** N'écoute plus l'onglet et arrête la boucle de `lancer`. */
  detruire(): void {
    this.document?.removeEventListener("visibilitychange", this.surVisibilite);
    if (this.image !== null) {
      (this.options.cancelAnimationFrame ?? globalThis.cancelAnimationFrame)(this.image);
      this.image = null;
    }
  }

  private planifier(): void {
    const raf = this.options.requestAnimationFrame ?? globalThis.requestAnimationFrame;
    this.image = raf(() => {
      this.image = null;
      const tick = this.tick();
      this.options.surTick?.(tick);
      if (!this.finie_) {
        this.planifier();
      }
    });
  }

  private compterTemps(n: number): number {
    let temps = 0;
    for (let i = 0; i < n; i++) {
      if (this.events[i * MOTS_EVENT] === F.EVT_BEAT) {
        temps++;
      }
    }
    return temps;
  }
}
