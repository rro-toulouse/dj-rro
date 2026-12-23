// Retour visuel du jeu (PRD M8, #191) : ce
// que le highway montre selon les jugements de chaque frame, sur la Note qu'ils désignent. Une Note
// réussie disparaît dans un éclat sur sa Lane ; une Note tenue brille jusqu'à sa fin ; une Note
// manquée ou cassée s'éteint en continuant de défiler. Un geste du Crossfader n'a pas de Lane : il ne
// donne ni coup, ni éclat, ni Fil terni. Chaque temps (Beat) donne une pulsation ;
// l'Euphoria et le Rewind sont relayés. Les temps sont en secondes, d'une horloge quelconque qui ne
// recule pas. Une Euphoria Phrase que le Judge dit ratée est retenue par son index de Zone (N7, #364).

import { CrossfadeTrack } from "./crossfade-track";
import * as EuphoriaGlyph from "./euphoria-glyph";
import { isHeld, surUneLane, type Lane, type Note, type Zone } from "./timeline";

/** Type d'un jugement. `stray` : appui sur un bouton de Lane sans Note à jouer. */
export type JudgeResultKind = "perfect" | "good" | "miss" | "stray" | "hold-complete" | "hold-broken";

/** Ce que le retour visuel lit d'un jugement ; le ticket 4 l'alimente depuis le Judge de rro-page. */
export interface JudgeResult {
  kind: JudgeResultKind;
  /** Index de la Note dans la liste donnée au Judge et au highway ; −1 pour un appui en trop. */
  noteIndex: number;
}

/** Aspect d'une Note sur le highway : affichée ou non, facteur de son émission (1 = normal), et
 * ratée (manquée ou cassée : ses arêtes passent au gris, docs/art/notes.md §1.5). */
export interface NoteLook {
  visible: boolean;
  glow: number;
  missed: boolean;
}

type Etat = "attente" | "reussie" | "tenue" | "eteinte";

/** Un coup réussi encore à l'écran : sa Lane, sa Note et son âge, en secondes. */
export interface Coup {
  lane: Lane;
  note: number;
  age: number;
}

const A_VENIR: NoteLook = { visible: true, glow: 1, missed: false };

export class HighwayFeedback {
  /** Durée de l'éclat d'une Note réussie, et de la pulsation d'un temps. */
  static readonly FLASH_SECONDS = 0.25;
  static readonly BEAT_SECONDS = 0.15;
  /** Durées des effets d'un coup, d'un Fil terni et du glitch d'une Note ratée (ADR 0022). */
  static readonly COUP_SECONDS = 0.8;
  static readonly TERNE_SECONDS = 1.5;
  static readonly GLITCH_SECONDS = 0.3;

  /** Émission d'une Note tenue, et d'une Note manquée ou cassée (facteurs). */
  static readonly HELD_GLOW = 1.8;
  static readonly DIM_GLOW = 0.25;

  private readonly notes: readonly Note[];
  private readonly etats: Etat[];
  /** Les crossfades sans geste, que le highway ne dessine pas : réussis, ils n'ont pas d'effet. */
  private readonly sansGeste: readonly boolean[];
  private readonly eclats = new Map<Lane, number>();
  private frappes: { lane: Lane; note: number; t: number }[] = [];
  private readonly rates = new Map<Lane, number>();
  private rate = Number.NEGATIVE_INFINITY;
  private temps = Number.NEGATIVE_INFINITY;
  private _euphoria = false;
  private _rewinding = false;
  private _phraseRatee = -1;

  /** `notes` : les Notes jouables, la même liste que celle du Judge, pour que les index concordent ;
   * `zones` : celles de la Timeline, où chercher les Euphoria Phrases. */
  constructor(
    notes: readonly Note[],
    private readonly zones: readonly Zone[] = [],
  ) {
    this.notes = notes;
    this.etats = new Array<Etat>(notes.length).fill("attente");
    const piste = new CrossfadeTrack(notes, zones);
    this.sansGeste = notes.map((n) => piste.sansGeste(n));
  }

  /** La dernière Euphoria Phrase ratée (index de Zone), −1 sans : elle le reste jusqu'à sa sortie du
   * highway, même une fois le Judge repassé hors phrase. */
  get phraseRatee(): number {
    return this._phraseRatee;
  }

  /** L'état de la phrase en cours selon le Judge à `songPositionFrames` : `ratee` dès son premier Miss. */
  phrase(ratee: boolean, songPositionFrames: number): void {
    if (!ratee) {
      return;
    }
    const index = EuphoriaGlyph.enCours(this.zones, songPositionFrames);
    if (index >= 0) {
      this._phraseRatee = index;
    }
  }

  get euphoria(): boolean {
    return this._euphoria;
  }

  get rewinding(): boolean {
    return this._rewinding;
  }

  /** Applique les jugements et les temps (Beat) d'une frame, à l'instant `timeSeconds`. */
  update(results: readonly JudgeResult[], beats: number, euphoria: boolean, rewinding: boolean, timeSeconds: number): void {
    for (const r of results) {
      const i = r.noteIndex;
      if (i < 0 || i >= this.notes.length) {
        continue;
      }
      switch (r.kind) {
        case "perfect":
        case "good":
          if (this.sansGeste[i]) {
            this.etats[i] = "reussie";
            break;
          }
          this.frapper(i, timeSeconds);
          if (surUneLane(this.notes[i]) && isHeld(this.notes[i])) {
            this.etats[i] = "tenue";
          } else {
            this.reussir(i, timeSeconds);
          }
          break;
        case "hold-complete":
          this.frapper(i, timeSeconds);
          this.reussir(i, timeSeconds);
          break;
        case "miss":
        case "hold-broken":
          this.etats[i] = "eteinte";
          if (surUneLane(this.notes[i])) {
            this.rates.set(this.notes[i].lane, timeSeconds);
          }
          this.rate = timeSeconds;
          break;
      }
    }
    if (beats > 0) {
      this.temps = timeSeconds;
    }
    this.frappes = this.frappes.filter((f) => timeSeconds - f.t < HighwayFeedback.COUP_SECONDS);
    this._euphoria = euphoria;
    this._rewinding = rewinding;
  }

  private frapper(i: number, timeSeconds: number): void {
    if (!surUneLane(this.notes[i])) {
      return;
    }
    const { lane } = this.notes[i];
    this.frappes.push({ lane, note: i, t: timeSeconds });
    this.rates.delete(lane);
  }

  /** Les coups réussis encore à l'écran à `timeSeconds` : le début et la fin d'une Note tenue en
   * sont chacun un. */
  coups(timeSeconds: number): Coup[] {
    return this.frappes
      .map(({ lane, note, t }) => ({ lane, note, age: timeSeconds - t }))
      .filter((c) => c.age >= 0 && c.age < HighwayFeedback.COUP_SECONDS);
  }

  /** Une Note de `lane` est tenue. */
  tenue(lane: Lane): boolean {
    return this.etats.some((etat, i) => etat === "tenue" && this.notes[i].lane === lane);
  }

  /** À quel point le Fil de `lane` est terni par une Note ratée à `timeSeconds`, de 1 à 0. */
  terne(lane: Lane, timeSeconds: number): number {
    const ecoule = timeSeconds - (this.rates.get(lane) ?? Number.NEGATIVE_INFINITY);
    return ecoule < 0 || ecoule >= HighwayFeedback.TERNE_SECONDS ? 0 : Math.exp(-2.5 * ecoule);
  }

  /** Intensité du glitch de la dernière Note ratée à `timeSeconds`, de 1 à 0. */
  glitch(timeSeconds: number): number {
    return decroissance(timeSeconds - this.rate, HighwayFeedback.GLITCH_SECONDS);
  }

  private reussir(i: number, timeSeconds: number): void {
    this.etats[i] = "reussie";
    if (surUneLane(this.notes[i])) {
      this.eclats.set(this.notes[i].lane, timeSeconds);
    }
  }

  /** Aspect de la Note `noteIndex`. */
  look(noteIndex: number): NoteLook {
    switch (this.etats[noteIndex]) {
      case "reussie":
        return { visible: false, glow: 1, missed: false };
      case "tenue":
        return { visible: true, glow: HighwayFeedback.HELD_GLOW, missed: false };
      case "eteinte":
        return { visible: true, glow: HighwayFeedback.DIM_GLOW, missed: true };
      default:
        return A_VENIR;
    }
  }

  /** Intensité de l'éclat sur la ligne de frappe de `lane` à `timeSeconds`, de 1 à 0. */
  flash(lane: Lane, timeSeconds: number): number {
    const debut = this.eclats.get(lane);
    return debut === undefined ? 0 : decroissance(timeSeconds - debut, HighwayFeedback.FLASH_SECONDS);
  }

  /** Intensité de la pulsation du dernier temps à `timeSeconds`, de 1 à 0. */
  beatPulse(timeSeconds: number): number {
    return decroissance(timeSeconds - this.temps, HighwayFeedback.BEAT_SECONDS);
  }
}

function decroissance(ecoule: number, duree: number): number {
  return ecoule < 0 || ecoule >= duree ? 0 : 1 - ecoule / duree;
}
