// Scène de jeu (PRD M14, ticket 3) : le highway, la platine 3D et le décor, dans le graphe de
// scène de Three.js. À chaque frame, l'état piloté (pilotage.ts) passe par le retour visuel des
// jugements (HighwayFeedback), le plan du highway et l'état visuel de la platine, puis par les
// vues. Le rendu (renderer, bloom, caméra) est l'affaire de la page (src/jeu/main.ts).

import { Group, type Object3D } from "three";
import { HighwayFeedback } from "../highway/highway-feedback";
import type { HighwayConfig } from "../highway/highway-layout";
import type { Theme, ThemeColor } from "../highway/theme";
import type { Timeline } from "../highway/timeline";
import { TurntableVisual } from "../highway/turntable-visual";
import type { EtatScene } from "./pilotage";
import { PlanHighway, type Plan } from "./plan-highway";
import { CompteurNotes, VueDecor, VueHighway, VuePlatine, type FournirAsset } from "./vues";

/** Les assets de la scène : une copie neuve d'un asset du highway à la demande, la platine
 * (SM_Turntable) et le décor (SM_Booth). */
export interface AssetsScene {
  highway: FournirAsset;
  platine: Object3D;
  decor: Object3D;
}

export class SceneJeu {
  readonly racine = new Group();
  readonly highway: VueHighway;
  private readonly platine: VuePlatine;
  private readonly decor: VueDecor;
  private readonly plan: PlanHighway;
  private readonly visuel = new TurntableVisual();
  private readonly compteur = new CompteurNotes();
  private feedback: HighwayFeedback;
  private accent: ThemeColor | null = null;
  private _dernierPlan: Plan = { placements: [], notes: [] };

  constructor(
    private readonly timeline: Timeline,
    private readonly theme: Theme,
    assets: AssetsScene,
    config: Partial<HighwayConfig> = {},
  ) {
    this.plan = new PlanHighway(timeline.notes, timeline.zones, theme, config);
    this.highway = new VueHighway(assets.highway, theme);
    this.platine = new VuePlatine(assets.platine, theme);
    this.decor = new VueDecor(assets.decor, theme);
    this.feedback = new HighwayFeedback(timeline.notes, timeline.zones);
    this.racine.add(this.decor.racine, this.highway.racine, this.platine.racine);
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

  /** Une frame : l'état piloté, à l'instant `timeSeconds`, `deltaSeconds` après la précédente. */
  frame(etat: EtatScene, timeSeconds: number, deltaSeconds: number): void {
    if (etat.recommence) {
      this.feedback = new HighwayFeedback(this.timeline.notes, this.timeline.zones);
    }
    this.feedback.update(etat.results, etat.beats, etat.euphoria, etat.rewinding, timeSeconds);
    this.feedback.phrase(etat.phraseRatee, etat.songPosition);
    this._dernierPlan = this.plan.composer(etat.songPosition, etat.videoOffsetUs, etat.crossfaderPosition, this.feedback, timeSeconds);
    this.highway.appliquer(this._dernierPlan.placements);
    this.compteur.frame(this._dernierPlan.notes);
    this.platine.appliquer(this.visuel.update(etat.platine, deltaSeconds));
    const accent = this.feedback.euphoria ? this.theme.euphoriaColor : this.feedback.rewinding ? this.theme.rewindColor : this.theme.accent;
    if (accent !== this.accent) {
      this.decor.accent(accent);
      this.accent = accent;
    }
  }
}
