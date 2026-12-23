// Scène de jeu (PRD M14, ticket 3 ; ADR 0022) : le highway, dans le graphe de scène de Three.js.
// À chaque frame, l'état piloté (pilotage.ts) passe par le retour visuel des jugements
// (HighwayFeedback) et le plan du highway, puis par les vues. Le rendu (renderer, bloom, caméra) est
// l'affaire de la page (src/jeu/main.ts).

import { Group } from "three";
import { TRAINE } from "../art/remanence";
import { HighwayFeedback } from "../highway/highway-feedback";
import type { Theme } from "../highway/theme";
import type { Timeline } from "../highway/timeline";
import type { Enveloppes } from "../signal/enveloppe";
import type { EtatOndes } from "../signal/ondes";
import { HighwayLayout, type HighwayConfig } from "../highway/highway-layout";
import { avanceAlignement, PREROLL, type Alignement } from "./alignement";
import { FERMETURE_FILTRE, OUVERTURE_FILTRE, Rampe } from "./euphorie";
import type { Gestes } from "./gestes-de-zone";
import type { EtatScene } from "./pilotage";
import { PlanHighway, type Plan } from "./plan-highway";
import { SANS_EFFETS } from "./effets";
import type { LectureStems, RoleTrait } from "./traits";
import { CompteurNotes, VueHighway, VueTraits, type FournirAsset } from "./vues";

/** Les assets de la scène : une copie neuve d'un asset du highway à la demande. */
export interface AssetsScene {
  highway: FournirAsset;
}

/** Ce qui fait bouger les Fils et le Signal : les enveloppes des Stems du Mix, et le goût du joueur
 * pour les animations. */
export interface Animation {
  enveloppes: Enveloppes;
  calme: () => boolean;
  /** Ce dont les ondes partent pour devenir les Fils ; absent : le highway est en place d'emblée. */
  ouverture?: Ouverture | null;
}

/** Le départ d'une Partie : les ondes telles que les menus les ont laissées, le rapport largeur /
 * hauteur de l'écran, et si la Partie est relancée. */
export interface Ouverture {
  ondes: EtatOndes;
  aspect: () => number;
  recommence: boolean;
}

export class SceneJeu {
  /** La machine suit : le Signal se dessine à l'horizon. */
  signal = true;
  readonly racine = new Group();
  readonly highway: VueHighway;
  /** Ce qui laisse une rémanence, et ce qui reste net : la ligne de frappe et ses anneaux. */
  readonly traits = new VueTraits(TRAINE);
  readonly nets = new VueTraits();
  private readonly plan: PlanHighway;
  private readonly compteur = new CompteurNotes();
  private readonly filtre = new Rampe(OUVERTURE_FILTRE, FERMETURE_FILTRE);
  private readonly rembobinage = new Rampe(0.15, 0.25);
  private feedback: HighwayFeedback;
  private _dernierPlan: Plan = { placements: [], traits: [], notes: [], effets: SANS_EFFETS };
  /** Les Fils sont en place : un Rewind ne rejoue pas l'alignement. */
  private alignee = false;

  constructor(
    private readonly timeline: Timeline,
    private readonly theme: Theme,
    assets: AssetsScene,
    config: Partial<HighwayConfig> = {},
    private readonly animation: Animation | null = null,
  ) {
    this.plan = new PlanHighway(timeline.notes, timeline.zones, theme, config, timeline.tempos);
    this.highway = new VueHighway(assets.highway, theme);
    this.feedback = new HighwayFeedback(timeline.notes, timeline.zones);
    this.racine.add(this.highway.racine, this.traits.maillage, this.nets.maillage);
    // La première image montre les ondes avant le premier snapshot du moteur.
    const alignement = this.alignement(-PREROLL);
    if (alignement) {
      this._dernierPlan = this.plan.composer(-PREROLL, 0, 0, null, 0, null, alignement);
      this.dessinerTraits();
    }
  }

  private dessinerTraits(): void {
    const net = (role: RoleTrait) => role === "ligne" || role === "anneau";
    this.traits.appliquer(this._dernierPlan.traits.filter((t) => !net(t.role)));
    this.nets.appliquer(this._dernierPlan.traits.filter((t) => net(t.role)));
  }

  /** L'alignement en cours à la position affichée, `null` une fois les Fils en place. */
  private alignement(affichee: number): Alignement | null {
    const ouverture = this.animation?.ouverture;
    if (!this.animation || !ouverture || this.alignee) {
      return null;
    }
    const k = avanceAlignement(affichee, { recommence: ouverture.recommence, calme: this.animation.calme() });
    this.alignee = k === 1;
    return this.alignee ? null : { k, ondes: ouverture.ondes, aspect: ouverture.aspect() };
  }

  get config(): Readonly<HighwayConfig> {
    return this.plan.layout.config;
  }

  /** Notes entrées dans le highway depuis le début (mode test). */
  get notesRendues(): number {
    return this.compteur.total;
  }

  /** Le plan de la dernière frame. */
  get dernierPlan(): Plan {
    return this._dernierPlan;
  }

  /** Ce que fait le joueur, chaque Deck à sa position affichée. */
  private gestes({ boutons, effet, positions, videoOffsetUs }: EtatScene): Gestes {
    const deck = (lane: "green" | "blue") => HighwayLayout.displayPosition(positions[lane], videoOffsetUs);
    return { boutons, effet, decks: { green: deck("green"), blue: deck("blue") } };
  }

  /** Le niveau de chaque Stem à sa position affichée. */
  private lire({ positions, videoOffsetUs }: EtatScene): LectureStems | null {
    if (!this.animation) {
      return null;
    }
    const { enveloppes, calme } = this.animation;
    const niveaux = { green: 0, blue: 0, red: 0 };
    const secondes = { green: 0, blue: 0, red: 0 };
    for (const lane of ["green", "blue", "red"] as const) {
      const position = HighwayLayout.displayPosition(positions[lane], videoOffsetUs);
      niveaux[lane] = enveloppes[lane].lire(position);
      secondes[lane] = position / 48_000;
    }
    return { niveaux, secondes, calme: calme(), signal: this.signal };
  }

  /** Une frame : l'état piloté, à l'instant `timeSeconds`. */
  frame(etat: EtatScene, timeSeconds: number): void {
    if (etat.recommence) {
      this.feedback = new HighwayFeedback(this.timeline.notes, this.timeline.zones);
    }
    this.feedback.update(etat.results, etat.beats, etat.euphoria, etat.rewinding, timeSeconds);
    this.feedback.phrase(etat.phraseRatee, etat.songPosition);
    const niveaux = {
      euphorie: this.filtre.avancer(etat.euphoria, timeSeconds),
      rembobinage: this.rembobinage.avancer(etat.rewinding, timeSeconds),
    };
    this._dernierPlan = this.plan.composer(etat.songPosition, etat.videoOffsetUs, etat.crossfaderPosition, this.feedback, timeSeconds, this.lire(etat), this.alignement(HighwayLayout.displayPosition(etat.songPosition, etat.videoOffsetUs)), niveaux, this.gestes(etat));
    this.highway.appliquer(this._dernierPlan.placements);
    this.dessinerTraits();
    this.compteur.frame(this._dernierPlan.notes);
  }
}
