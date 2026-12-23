// Thème d'affichage (PRD M8, #192) : palette des Lanes
// et des marqueurs, accent du décor, ambiances de l'Euphoria et du Rewind, intensités d'émission et
// du bloom, et forme des Notes. Les Lanes gardent leurs noms (Green, Red, Blue) : seul l'affichage
// change.

import type { Lane } from "./timeline";

/** Couleur d'un thème, en composantes linéaires de 0 à 1. */
export class ThemeColor {
  constructor(
    readonly r: number,
    readonly g: number,
    readonly b: number,
  ) {}

  distanceTo(autre: ThemeColor): number {
    return Math.hypot(this.r - autre.r, this.g - autre.g, this.b - autre.b);
  }
}

/** Forme des Notes d'une Lane : la même pour toutes, sauf en « Contraste élevé ». */
export type NoteShape = "bar" | "diamond" | "tall";

const GRIS = new ThemeColor(0.5, 0.5, 0.5);

const c = (r: number, g: number, b: number) => new ThemeColor(r, g, b);

interface Reglages {
  id: string;
  name: string;
  green: ThemeColor;
  red: ThemeColor;
  blue: ThemeColor;
  crossfade: ThemeColor;
  spike: ThemeColor;
  accent: ThemeColor;
  euphoriaColor: ThemeColor;
  rewindColor: ThemeColor;
  laneGlow: number;
  zoneGlow: number;
  noteGlow: number;
  markerGlow: number;
  bloomIntensity: number;
  formesParLane: boolean;
}

export class Theme {
  readonly id: string;
  readonly name: string;
  readonly green: ThemeColor;
  readonly red: ThemeColor;
  readonly blue: ThemeColor;
  readonly crossfade: ThemeColor;
  readonly spike: ThemeColor;
  readonly accent: ThemeColor;
  readonly euphoriaColor: ThemeColor;
  readonly rewindColor: ThemeColor;
  readonly laneGlow: number;
  readonly zoneGlow: number;
  readonly noteGlow: number;
  readonly markerGlow: number;
  readonly bloomIntensity: number;
  private readonly formesParLane: boolean;

  private constructor(r: Reglages) {
    this.id = r.id;
    this.name = r.name;
    this.green = r.green;
    this.red = r.red;
    this.blue = r.blue;
    this.crossfade = r.crossfade;
    this.spike = r.spike;
    this.accent = r.accent;
    this.euphoriaColor = r.euphoriaColor;
    this.rewindColor = r.rewindColor;
    this.laneGlow = r.laneGlow;
    this.zoneGlow = r.zoneGlow;
    this.noteGlow = r.noteGlow;
    this.markerGlow = r.markerGlow;
    this.bloomIntensity = r.bloomIntensity;
    this.formesParLane = r.formesParLane;
  }

  /** Couleur d'une Lane ; gris pour une Lane sans couleur propre (Zone `all`). */
  lane(lane: Lane): ThemeColor {
    return lane === "green" ? this.green : lane === "red" ? this.red : lane === "blue" ? this.blue : GRIS;
  }

  /** Forme des Notes d'une Lane. */
  shape(lane: Lane): NoteShape {
    if (!this.formesParLane) {
      return "bar";
    }
    return lane === "red" ? "diamond" : lane === "blue" ? "tall" : "bar";
  }

  /** Le style de M8 : couleurs vives, bloom marqué. */
  static readonly NEON = new Theme({
    id: "neon",
    name: "Néon",
    green: c(0.2, 0.85, 0.3),
    red: c(0.9, 0.2, 0.2),
    blue: c(0.25, 0.45, 0.95),
    crossfade: c(0.95, 0.9, 0.3),
    spike: c(1, 0.6, 0.1),
    accent: c(0.75, 0.25, 1),
    euphoriaColor: c(0.42, 0.16, 1),
    rewindColor: c(1, 0.35, 0.6),
    laneGlow: 0.06,
    zoneGlow: 0.3,
    noteGlow: 1.2,
    markerGlow: 2,
    bloomIntensity: 1.6,
    formesParLane: false,
  });

  /** Palette lisible par les daltoniens (d'après Okabe et Ito) : vert bleuté, vermillon plus rouge
   * (il reste orangé une fois saturé par l'émission), bleu ciel ; les Lanes se distinguent aussi par
   * la forme de leurs Notes. */
  static readonly HIGH_CONTRAST = new Theme({
    id: "high-contrast",
    name: "Contraste élevé",
    green: c(0, 0.62, 0.45),
    red: c(0.9, 0.2, 0),
    blue: c(0.35, 0.7, 0.9),
    crossfade: c(0.95, 0.9, 0.25),
    spike: c(0.8, 0.6, 0.7),
    accent: c(0.9, 0.9, 0.9),
    euphoriaColor: c(0.95, 0.9, 0.25),
    rewindColor: c(0.8, 0.6, 0.7),
    laneGlow: 0.12,
    zoneGlow: 0.4,
    noteGlow: 1.2,
    markerGlow: 2.2,
    bloomIntensity: 1.2,
    formesParLane: true,
  });

  /** Couleurs adoucies, peu de bloom. */
  static readonly SOBER = new Theme({
    id: "sober",
    name: "Sobre",
    green: c(0.42, 0.66, 0.48),
    red: c(0.76, 0.42, 0.42),
    blue: c(0.42, 0.53, 0.78),
    crossfade: c(0.8, 0.78, 0.6),
    spike: c(0.8, 0.65, 0.5),
    accent: c(0.5, 0.5, 0.62),
    euphoriaColor: c(0.6, 0.5, 0.85),
    rewindColor: c(0.75, 0.55, 0.65),
    laneGlow: 0.04,
    zoneGlow: 0.2,
    noteGlow: 0.9,
    markerGlow: 1.2,
    bloomIntensity: 0.6,
    formesParLane: false,
  });

  static readonly ALL: readonly Theme[] = [Theme.NEON, Theme.HIGH_CONTRAST, Theme.SOBER];

  static readonly DEFAULT = Theme.NEON;

  /** Le thème d'identifiant `id` (réglages d'affichage) ; Néon sinon. */
  static fromId(id: string | null | undefined): Theme {
    return Theme.ALL.find((t) => t.id === id) ?? Theme.DEFAULT;
  }
}
