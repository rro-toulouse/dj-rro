// Le HUD et l'écran de fin (PRD M14, ticket 4), repris de HudView (Unity) sans rien de nouveau.
// HUD : score, série (streak), multiplicateur, Notes qui mènent au prochain, charges de Rewind, jauge d'Euphoria et dernier
// jugement. Fin : score, nombre de jugements par type et meilleur streak. Les vues donnent des
// nombres et des clés du catalogue `partie` (PRD M18) : les composants Svelte les écrivent dans la
// langue du joueur, les nombres par `Intl.NumberFormat`.

import type { Cle } from "../i18n/types";
import * as P from "../partie/format";
import type { EtatJuge, Resultat } from "../partie/partie";

/** Segments d'Euphoria au plus (JudgeConfig::euphoria_max_segments, rro-judge). */
export const EUPHORIA_MAX_SEGMENTS = 3;
/** Durée de l'Euphoria par segment, en temps (JudgeConfig::euphoria_beats_per_segment, rro-judge). */
export const EUPHORIA_TEMPS_PAR_SEGMENT = 16;
/** Charges de Rewind au plus : le Judge n'en garde qu'une (rro-judge, score.rs). */
export const REWIND_MAX_CHARGES = 1;
/** Paliers de la série, en Notes d'affilée : x2, x3 et x4 (JudgeConfig::multiplier_steps, rro-judge ;
 * vérifiés sur le vrai Judge par tests/partie/juge-page.test.ts). */
const PALIERS = [8, 16, 24];
/** Notes entre deux paliers : les barreaux de la jauge du prochain multiplicateur. */
export const NOTES_PAR_PALIER = 8;
/** Durée de la chute de cette jauge quand la série casse, en ms. */
export const DUREE_PERTE = 400;
/** Durée du rappel de la Rewind Charge, en ms. */
export const DUREE_RAPPEL = 3_000;

/** Les jugements par `kind` : leur identifiant, celui de JudgeResultKind (Unity), et leur clé. */
const JUGEMENTS: Record<number, { id: string; cle: Cle }> = {
  [P.RESULT_PERFECT]: { id: "Perfect", cle: "partie.jugement.perfect" },
  [P.RESULT_GOOD]: { id: "Good", cle: "partie.jugement.good" },
  [P.RESULT_MISS]: { id: "Miss", cle: "partie.jugement.miss" },
  [P.RESULT_STRAY]: { id: "Stray", cle: "partie.jugement.stray" },
  [P.RESULT_HOLD_COMPLETE]: { id: "HoldComplete", cle: "partie.jugement.holdComplete" },
  [P.RESULT_HOLD_BROKEN]: { id: "HoldBroken", cle: "partie.jugement.holdBroken" },
};
const KINDS = [
  P.RESULT_PERFECT,
  P.RESULT_GOOD,
  P.RESULT_MISS,
  P.RESULT_STRAY,
  P.RESULT_HOLD_COMPLETE,
  P.RESULT_HOLD_BROKEN,
];

export interface VueHud {
  score: number;
  serie: number;
  multiplicateur: number;
  /** Paliers atteints par la série, de 0 à 3. */
  palier: number;
  /** Le palier vient d'une série qui monte : le multiplicateur prend la place de l'ancien. */
  monte: boolean;
  /** Le prochain multiplicateur, à sa vraie valeur, et les Notes déjà réussies vers lui ; `null` au
   * plus haut. */
  prochain: { multiplicateur: number; notes: number } | null;
  /** Le passage rejoué ne touche pas à la série : la jauge attend. */
  suspendue: boolean;
  /** La série vient de casser : le multiplicateur perdu (`null` sans palier perdu), et la jauge
   * d'avant, dont les `notes` tombent à 0. */
  perte: { multiplicateur: number | null; prochain: number; notes: number } | null;
  rewind: number;
  rewindMax: number;
  /** Temps passés avec une Rewind Charge prête : le disque recule d'un cran à chacun. */
  crans: number;
  /** Une série vient de casser et une Rewind Charge est prête. */
  rappel: boolean;
  /** Segments d'Euphoria gagnés et pas encore dépensés, sur `euphoriaMax`. */
  euphoria: number;
  /** Ce que la jauge montre, en segments : ceux gagnés, ou ce qui reste de l'Euphoria en cours. */
  jauge: number;
  euphoriaMax: number;
  titreEuphoria: Cle;
  euphoriaActive: boolean;
  /** Le dernier jugement, `null` avant le premier. */
  jugement: Cle | null;
}

/** Le temps écoulé depuis le tick précédent : `dt` en ms, `temps` en temps du Mix. */
export interface AvanceHud {
  dt?: number;
  temps?: number;
  pause?: boolean;
}

const palierDe = (serie: number) => PALIERS.filter((p) => serie >= p).length;
/** Le multiplicateur d'un palier, doublé pendant l'Euphoria ou le passage rejoué, sans cumul. */
const valeur = (palier: number, etat: EtatJuge | null) => (palier + 1) * (etat?.euphoriaActive || etat?.replaying ? 2 : 1);

export class Hud {
  private etat: EtatJuge | null = null;
  private jugement: Cle | null = null;
  private crans = 0;
  /** Ce qui reste du rappel, en ms. */
  private rappel = 0;
  private monte = false;
  private perte: VueHud["perte"] = null;
  /** Ce qui reste de la chute, en ms. */
  private chute = 0;

  /** Les jugements et l'état du Judge d'un tick. */
  maj(resultats: readonly Resultat[], etat: EtatJuge | null, { dt = 0, temps = 0, pause = false }: AvanceHud = {}): void {
    this.rappel = Math.max(0, this.rappel - dt);
    this.chute = Math.max(0, this.chute - dt);
    const perdue = this.seriePerdue(resultats, etat);
    if (perdue > 0) {
      this.rappel = DUREE_RAPPEL;
      this.perdre(perdue);
    }
    const palier = palierDe(etat?.streak ?? 0);
    const avant = palierDe(this.etat?.streak ?? 0);
    if (palier !== avant) {
      this.monte = this.etat !== null && palier > avant;
    }
    if (etat?.rewindCharges) {
      this.crans += temps;
    }
    if (pause || !etat?.rewindCharges) {
      this.rappel = 0;
    }
    this.etat = etat;
    const dernier = resultats.at(-1);
    if (dernier) {
      this.jugement = JUGEMENTS[dernier.kind]?.cle ?? null;
    }
  }

  /** La série à laquelle un Miss ou un Stray a mis fin, même commencée dans ce tick ; 0 sinon. Le
   * passage rejoué ne touche pas à la série (rro-judge, score.rs). */
  private seriePerdue(resultats: readonly Resultat[], etat: EtatJuge | null): number {
    if (etat?.replaying) {
      return 0;
    }
    let serie = this.etat?.streak ?? 0;
    let perdue = 0;
    for (const { kind } of resultats) {
      if (kind === P.RESULT_PERFECT || kind === P.RESULT_GOOD) {
        serie++;
      } else if (kind === P.RESULT_MISS || kind === P.RESULT_STRAY) {
        perdue = Math.max(perdue, serie);
        serie = 0;
      }
    }
    return perdue;
  }

  private perdre(serie: number): void {
    const palier = palierDe(serie);
    const plein = palier === PALIERS.length;
    this.chute = DUREE_PERTE;
    this.perte = {
      multiplicateur: palier > 0 ? valeur(palier, this.etat) : null,
      prochain: valeur(plein ? palier : palier + 1, this.etat),
      notes: plein ? NOTES_PAR_PALIER : serie % NOTES_PAR_PALIER,
    };
  }

  vue(): VueHud {
    const e = this.etat;
    const serie = e?.streak ?? 0;
    const palier = palierDe(serie);
    return {
      score: e?.score ?? 0,
      serie,
      multiplicateur: e?.multiplier ?? 1,
      palier,
      monte: this.monte,
      prochain: palier === PALIERS.length ? null : { multiplicateur: valeur(palier + 1, e), notes: serie % NOTES_PAR_PALIER },
      suspendue: e?.replaying ?? false,
      perte: this.chute > 0 && this.perte ? { ...this.perte, notes: (this.perte.notes * this.chute) / DUREE_PERTE } : null,
      rewind: e?.rewindCharges ?? 0,
      rewindMax: REWIND_MAX_CHARGES,
      crans: this.crans,
      rappel: this.rappel > 0,
      euphoria: e?.euphoriaSegments ?? 0,
      jauge: e?.euphoriaActive ? e.euphoriaTemps / EUPHORIA_TEMPS_PAR_SEGMENT : (e?.euphoriaSegments ?? 0),
      euphoriaMax: EUPHORIA_MAX_SEGMENTS,
      titreEuphoria: e?.euphoriaActive ? "partie.euphoria.active" : "partie.euphoria",
      euphoriaActive: e?.euphoriaActive ?? false,
      jugement: this.jugement,
    };
  }
}

/** Points de la courbe du score, au plus. */
export const POINTS_COURBE = 512;

export interface VueBilan {
  score: number;
  meilleurStreak: number;
  /** Par type : l'identifiant du jugement (`Perfect`, pour `data-testid`), sa clé et son nombre. */
  jugements: { id: string; cle: Cle; nombre: number }[];
}

/** Ce que l'écran de fin montre d'une Partie. Le meilleur streak vient du Judge : relevé à chaque
 * tick, il manquerait une série qui retombe entre deux ticks d'une machine lente (#310). */
export class Bilan {
  private readonly nombres = new Map<number, number>(KINDS.map((k) => [k, 0]));
  private score = 0;
  private meilleur = 0;
  /** Le score au fil de la Partie, à pas réguliers : la courbe de l'écran de fin. */
  readonly courbe: number[] = [];
  private pas = 1;
  private ticks = 0;

  maj(resultats: readonly Resultat[], etat: EtatJuge | null): void {
    for (const r of resultats) {
      this.nombres.set(r.kind, (this.nombres.get(r.kind) ?? 0) + 1);
    }
    if (etat) {
      this.score = etat.score;
      this.meilleur = etat.meilleurStreak;
      if (this.ticks++ % this.pas === 0) {
        this.courbe.push(etat.score);
      }
      // Pleine, la courbe garde un point sur deux et ralentit : sa taille reste bornée.
      if (this.courbe.length >= POINTS_COURBE) {
        for (let i = 0; i < POINTS_COURBE / 2; i++) {
          this.courbe[i] = this.courbe[2 * i];
        }
        this.courbe.length = POINTS_COURBE / 2;
        this.pas *= 2;
      }
    }
  }

  vue(): VueBilan {
    return {
      score: this.score,
      meilleurStreak: this.meilleur,
      jugements: KINDS.map((k) => ({ ...JUGEMENTS[k], nombre: this.nombres.get(k) ?? 0 })),
    };
  }
}
