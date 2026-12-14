// Plan du highway pour une frame (PRD M14, ticket 3), porté de HighwayView.Render (Unity, PRD M8 et
// M9) : la liste des assets à poser, avec leur pose (repère de Unity) et leur peinture. Logique
// pure, sans Three.js : vue-highway.ts applique le plan aux objets de la scène.
//
// Le highway a trois Lanes : Red est une piste fixe, Green et Blue sont le fil de leur Stem, qui
// suit le Crossfader attendu (PRD M9 §2.1). Les Notes, les accords, les Zones, les phrases Euphoria,
// les traînées et le retour visuel des jugements (HighwayFeedback) s'y ajoutent.

import { CrossfadeTrack, type WireJoint, type WirePoint } from "../highway/crossfade-track";
import * as EuphoriaGlyph from "../highway/euphoria-glyph";
import { HighwayFeedback, type NoteLook } from "../highway/highway-feedback";
import {
  HighwayLayout,
  type HighwayConfig,
  type HighwayItem,
  type WireSegment,
} from "../highway/highway-layout";
import * as NoteGlyph from "../highway/note-glyph";
import * as NoteSlots from "../highway/note-slots";
import { ThemeColor, type Theme } from "../highway/theme";
import type { Lane, Note, Zone } from "../highway/timeline";
import * as ZoneGlyph from "../highway/zone-glyph";
import * as ZonePlate from "../highway/zone-plate";
import { euler, type Pose } from "./repere";
import { jetonElement, jetonZone, pose, poseElement, posePoint, poseSegment, PLATE_WIDTH, ZONE_TOP_Y } from "./pose";

/**
 * Rôle d'un objet du highway :
 * - `note` : une Note (palet ou chevron), qui compte parmi les Notes rendues ;
 * - `accord`, `zone` : barre d'accord et plaque de Zone ;
 * - `trainee` : segment et pièce d'une traînée ;
 * - `icone`, `rayure`, `barre` : habillage des Zones ; `euphoria` : rails et portiques ;
 * - `piste` : la piste Red ; `bande`, `fil`, `noeud-fil` : la bande, le fil et les nœuds des
 *   Stems Green et Blue ;
 * - `eclat` : éclat d'une Note réussie ; `ligne` : ligne de frappe ; `crossfader` : son marqueur.
 */
export type Role =
  | "note"
  | "accord"
  | "zone"
  | "trainee"
  | "icone"
  | "rayure"
  | "barre"
  | "euphoria"
  | "piste"
  | "bande"
  | "fil"
  | "noeud-fil"
  | "eclat"
  | "ligne"
  | "crossfader";

/** Un asset posé et peint. Avec `slots`, ses slots M_Body, M_Edge et M_Fill sont peints par
 * NoteSlots.paint (jeton, aspect, ambiance), et ses autres parties de `legacy` × `legacyGlow` ;
 * sans, tout l'objet est peint de `legacy` × `legacyGlow`. */
export interface Placement {
  asset: string;
  role: Role;
  /** Index de la Note ou de la Zone, −1 pour les autres. */
  index: number;
  pose: Pose;
  slots: boolean;
  token: ThemeColor;
  look: NoteLook;
  mood: NoteSlots.NoteMood;
  legacy: ThemeColor;
  legacyGlow: number;
}

/** Le plan d'une frame : les objets à poser, et les Notes rendues (index). */
export interface Plan {
  placements: Placement[];
  notes: number[];
}

const BLANC = new ThemeColor(1, 1, 1);
const NORMAL: NoteLook = { visible: true, glow: 1, missed: false };
/** L'état « Ratée » d'une Note manquée (§1.5), pour les pièces d'une phrase Euphoria ratée. */
const RATEE: NoteLook = { visible: true, glow: HighwayFeedback.DIM_GLOW, missed: true };
const LANES: readonly Lane[] = ["green", "red", "blue"];
const FILS: readonly Lane[] = ["green", "blue"];

/** Intensité de l'éclat d'une Note réussie. */
export const FLASH_GLOW = 4;
/** Éclat des arêtes du fil, relatif à noteGlow. */
export const WIRE_GLOW = 0.6;
/** Largeur d'un segment de fil, et hauteur de son centre et de ses nœuds. */
export const WIRE_WIDTH = 0.07;
export const WIRE_Y = -0.03;
/** Hauteur du centre d'un segment de traînée et de ses pièces. */
const TAIL_Y = 0.015;
const TAIL_PIECE_Y = 0.02;
/** Éclat des rayures d'une Scratch Zone, relatif à celui de la Zone. */
const STRIPE_GLOW = 3;
/** Côté de SM_ZoneGate. */
const GATE_SIDE = 0.04;
/** Icône d'entrée de Zone : côté et inclinaison vers l'arrière, en degrés. */
const ICON_SIZE = 0.6;
const ICON_TILT = 20;
/** Largeur de l'asset de la ligne de frappe (SM_HitLine). */
const HIT_LINE_WIDTH = 3.2;

/** Les assets que le plan peut poser : ceux de public/art/Highway, chargés au lancement. */
export const ASSETS_HIGHWAY: readonly string[] = [
  "SM_Chevron",
  "SM_ChevronDouble",
  "SM_ChevronOutline",
  "SM_ChevronSpike",
  "SM_ChordLink",
  "SM_Crossfader",
  "SM_EuphoriaGate",
  "SM_EuphoriaGateLow",
  "SM_EuphoriaRail",
  "SM_HitLine",
  "SM_IconCentre",
  "SM_IconDial",
  "SM_IconFader",
  "SM_IconPad",
  "SM_Lane",
  "SM_NoteScratch",
  "SM_NoteTap",
  "SM_NoteTapDiamond",
  "SM_NoteTapTall",
  "SM_TailJoint",
  "SM_TailStop",
  "SM_TailStraight",
  "SM_TailZigzag",
  "SM_WireJoint",
  "SM_WireSegment",
  "SM_ZoneGate",
  "SM_ZonePlate",
  "SM_ZoneStripe",
];

export class PlanHighway {
  readonly layout: HighwayLayout;
  readonly track: CrossfadeTrack;
  private readonly items: HighwayItem[] = [];
  private readonly trace: WirePoint[] = [];
  private readonly jointures: WireJoint[] = [];
  private readonly segmentsFil: WireSegment[] = [];
  private readonly zigzag: WirePoint[] = [];
  private readonly centres: number[] = [];
  private readonly portes: number[] = [];
  private readonly piecesEuphoria: EuphoriaGlyph.EuphoriaPiece[] = [];

  constructor(
    readonly notes: readonly Note[],
    readonly zones: readonly Zone[],
    readonly theme: Theme,
    config: Partial<HighwayConfig> = {},
  ) {
    this.layout = new HighwayLayout(config);
    this.track = new CrossfadeTrack(notes, zones);
  }

  private get config(): Readonly<HighwayConfig> {
    return this.layout.config;
  }

  /** Le plan pour une Song Position, un offset vidéo et une position du Crossfader. Avec
   * `feedback`, le retour visuel des jugements à l'instant `timeSeconds`. */
  composer(
    songPositionFrames: number,
    videoOffsetUs: number,
    crossfaderPosition: number,
    feedback: HighwayFeedback | null,
    timeSeconds: number,
  ): Plan {
    const plan: Plan = { placements: [], notes: [] };
    const affichee = HighwayLayout.displayPosition(songPositionFrames, videoOffsetUs);
    const ambiance = NoteSlots.mood(feedback?.euphoria ?? false, feedback?.rewinding ?? false);
    this.items.length = 0;
    this.layout.visible(this.notes, this.zones, affichee, this.items, this.track);
    const zonesHabillees = new Set<number>();
    for (const item of this.items) {
      // Une phrase Euphoria n'a pas de plaque : ses rails et ses portiques la balisent.
      if (item.kind === "zone" && EuphoriaGlyph.is(item.zoneKind)) {
        continue;
      }
      const aspect = feedback && item.kind !== "zone" ? feedback.look(item.index) : NORMAL;
      if (!aspect.visible) {
        continue;
      }
      const forme = NoteGlyph.shape(item);
      const { token, eclat } = jetonElement(item, this.theme, this.config);
      const role: Role = item.kind === "zone" ? "zone" : item.kind === "chord" ? "accord" : "note";
      plan.placements.push({
        asset: NoteGlyph.asset(forme, this.theme.shape(item.lane)),
        role,
        index: item.index,
        pose: poseElement(item, forme, this.theme, this.config),
        slots: true,
        token,
        look: aspect,
        mood: ambiance,
        legacy: token,
        legacyGlow: eclat * aspect.glow,
      });
      if (role === "note") {
        plan.notes.push(item.index);
      }
      this.trainee(item, aspect, ambiance, plan.placements);
      if (item.kind === "zone") {
        this.habillerZone(item, token, ambiance, zonesHabillees, plan.placements);
        this.barres(item, affichee, ambiance, plan.placements);
      }
    }
    this.euphoria(affichee, feedback?.phraseRatee ?? -1, ambiance, plan.placements);
    plan.placements.push(
      this.marqueur("crossfader", "SM_Crossfader", posePoint(this.layout.crossfaderX(crossfaderPosition), 0.15, 0, 0.3), BLANC, this.theme.markerGlow),
    );
    const eclatFil = WIRE_GLOW * eclatDesPistes(feedback, timeSeconds);
    for (const lane of FILS) {
      this.fil(lane, affichee, ambiance, eclatFil, this.piste(lane, feedback, timeSeconds), plan.placements);
    }
    this.ambiance(feedback, timeSeconds, affichee, plan.placements);
    return plan;
  }

  /** Traînée d'une Note tenue : un ruban droit fermé par sa butée, ou un zigzag dont un nœud
   * masque chaque pointe (N1, N4). */
  private trainee(item: HighwayItem, aspect: NoteLook, ambiance: NoteSlots.NoteMood, sortie: Placement[]): void {
    const forme = NoteGlyph.tail(item);
    if (forme === "none") {
      return;
    }
    const { segment, piece } = NoteGlyph.tailAssets(forme);
    const token = this.theme.lane(item.lane);
    const glow = this.theme.noteGlow * aspect.glow;
    const poser = (asset: string, p: Pose) =>
      sortie.push(this.peint("trainee", asset, item.index, p, token, aspect, ambiance, token, glow));
    const points = this.zigzag;
    if (forme === "zigzag") {
      NoteGlyph.zigzag(item.x, item.zStart, item.zEnd, points);
    } else {
      points.length = 0;
      points.push({ z: item.zStart, x: item.x }, { z: item.zEnd, x: item.x });
    }
    for (let i = 0; i + 1 < points.length; i++) {
      poser(segment, poseSegment(points[i], points[i + 1], TAIL_Y));
    }
    if (forme === "zigzag") {
      for (let i = 1; i + 1 < points.length; i++) {
        poser(piece, posePoint(points[i].x, TAIL_PIECE_Y, points[i].z));
      }
    } else if (item.kind !== "freestyle") {
      // Un repère freestyle tenu n'a que sa traînée (N16).
      poser(piece, posePoint(item.x, TAIL_PIECE_Y, item.zEnd));
    }
  }

  /** Rayures d'une Scratch Zone, et icône à l'entrée d'une Zone d'effets, de sample, de crossfade
   * freestyle ou de centre forcé, sur son premier morceau visible. */
  private habillerZone(
    item: HighwayItem,
    couleur: ThemeColor,
    ambiance: NoteSlots.NoteMood,
    habillees: Set<number>,
    sortie: Placement[],
  ): void {
    if (ZonePlate.shape(item.zoneKind, item.lane, this.config).striped) {
      const jeton = jetonZone(item, this.theme, this.config);
      const aspect: NoteLook = { visible: true, glow: (this.theme.zoneGlow * STRIPE_GLOW) / this.theme.noteGlow, missed: false };
      ZoneGlyph.stripes(item.zStart, item.zEnd, this.centres);
      for (const z of this.centres) {
        sortie.push(
          this.peint("rayure", ZonePlate.STRIPE_ASSET, item.index, posePoint(item.x, ZONE_TOP_Y + 0.006, z), jeton, aspect, ambiance, couleur, this.theme.zoneGlow),
        );
      }
    }
    const icone = ZoneGlyph.icon(item.zoneKind);
    const asset = ZoneGlyph.iconAsset(icone);
    if (asset === null || habillees.has(item.index)) {
      return;
    }
    habillees.add(item.index);
    const token = ZoneGlyph.iconToken(item.zoneKind, item.lane, this.theme);
    const p = pose(item.x, ICON_SIZE / 2 + 0.15, item.zStart, euler(ICON_TILT, 0, 0), ICON_SIZE, ICON_SIZE, ICON_SIZE);
    sortie.push(this.peint("icone", asset, item.index, p, token, NORMAL, ambiance, token, this.theme.noteGlow));
  }

  /** Barres d'entrée et de sortie d'un morceau de Zone (SM_ZoneGate, N6), élargies comme lui. */
  private barres(item: HighwayItem, affichee: number, ambiance: NoteSlots.NoteMood, sortie: Placement[]): void {
    this.layout.gates(this.zones[item.index], item, affichee, this.portes);
    const largeur = ZonePlate.shape(item.zoneKind, item.lane, this.config).width;
    const token = jetonZone(item, this.theme, this.config);
    for (const z of this.portes) {
      const p = pose(item.x, ZONE_TOP_Y + GATE_SIDE / 2, z, euler(0, 0, 0), largeur / PLATE_WIDTH, 1, 1);
      sortie.push(this.peint("barre", ZonePlate.GATE_ASSET, item.index, p, token, NORMAL, ambiance, token, this.theme.noteGlow));
    }
  }

  /** Rails et portiques des phrases Euphoria visibles, au jeton Euphoria ; ceux de la phrase `ratee`
   * à l'état « Ratée », comme une Note manquée. */
  private euphoria(affichee: number, ratee: number, ambiance: NoteSlots.NoteMood, sortie: Placement[]): void {
    EuphoriaGlyph.pieces(this.layout, this.zones, affichee, this.piecesEuphoria, ratee);
    const token = this.theme.euphoriaColor;
    for (const piece of this.piecesEuphoria) {
      const y = piece.part === "gate" ? 0.45 : piece.part === "gate-low" ? 0.125 : 0.04;
      const z = (piece.zStart + piece.zEnd) / 2;
      const p =
        piece.part === "rail" ? pose(piece.x, y, z, euler(0, 0, 0), 1, 1, piece.zEnd - piece.zStart) : posePoint(piece.x, y, z);
      const aspect = piece.missed ? RATEE : NORMAL;
      sortie.push(
        this.peint("euphoria", EuphoriaGlyph.asset(piece.part), piece.index, p, token, aspect, ambiance, token, this.theme.noteGlow * aspect.glow),
      );
    }
  }

  /** Le fil de `lane` : une bande de Lane sous chaque segment le long du highway, le fil plein ou
   * en pointillés, et un nœud à chaque angle de marche et sur chaque pointe de spike. */
  private fil(
    lane: Lane,
    affichee: number,
    ambiance: NoteSlots.NoteMood,
    eclat: number,
    { couleur: piste, eclat: eclatPiste }: { couleur: ThemeColor; eclat: number },
    sortie: Placement[],
  ): void {
    this.layout.wire(lane, this.track, affichee, this.trace);
    for (let i = 0; i + 1 < this.trace.length; i++) {
      const [a, b] = [this.trace[i], this.trace[i + 1]];
      if (b.z - a.z > 1e-4) {
        const p = poseSegment(a, b, -0.05);
        p.scale = { x: 0.8 * this.config.laneSpacing, y: 0.02, z: p.scale.z };
        sortie.push(this.marqueur("bande", "SM_Lane", p, piste, eclatPiste));
      }
    }
    const token = this.theme.lane(lane);
    const look: NoteLook = { visible: true, glow: eclat, missed: false };
    const glow = this.theme.noteGlow * eclat;
    this.layout.wireSegments(this.trace, this.zones, affichee, this.segmentsFil);
    for (const segment of this.segmentsFil) {
      const longueur = Math.hypot(segment.b.z - segment.a.z, segment.b.x - segment.a.x);
      if (longueur < 1e-4) {
        continue;
      }
      const p = poseSegment(segment.a, segment.b, WIRE_Y);
      // Prolongé pour couvrir les angles ; un tiret garde sa longueur.
      p.scale = { x: 1, y: 1, z: longueur + (segment.dashed ? 0 : WIRE_WIDTH) };
      sortie.push(this.peint("fil", NoteGlyph.WIRE_ASSETS.segment, -1, p, token, look, ambiance, token, glow));
    }
    HighwayLayout.wireJoints(this.trace, this.jointures);
    for (const j of this.jointures) {
      const jeton = j.isSpike ? this.theme.spike : token;
      sortie.push(this.peint("noeud-fil", NoteGlyph.WIRE_ASSETS.joint, -1, posePoint(j.x, WIRE_Y, j.z), jeton, look, ambiance, jeton, glow));
    }
  }

  /** Couleur et éclat de la piste de `lane` : pulsation des temps, Euphoria, Rewind. */
  private piste(lane: Lane, feedback: HighwayFeedback | null, t: number): { couleur: ThemeColor; eclat: number } {
    let couleur = this.theme.lane(lane);
    let eclat = this.theme.laneGlow * (1 + 1.5 * (feedback?.beatPulse(t) ?? 0));
    if (feedback?.euphoria) {
      couleur = melanger(couleur, this.theme.euphoriaColor, 0.5);
      eclat *= 4;
    } else if (feedback?.rewinding) {
      eclat *= 0.3;
    }
    return { couleur, eclat };
  }

  /** La piste Red, les éclats des Notes réussies et la ligne de frappe, selon le retour visuel. */
  private ambiance(feedback: HighwayFeedback | null, t: number, affichee: number, sortie: Placement[]): void {
    const pulsation = feedback?.beatPulse(t) ?? 0;
    for (const lane of LANES) {
      const { couleur, eclat } = this.piste(lane, feedback, t);
      if (lane === "red") {
        const longueur = this.config.length;
        const p = pose(this.layout.laneX(lane), -0.05, longueur / 2, euler(0, 0, 0), 0.8 * this.config.laneSpacing, 0.02, longueur);
        sortie.push(this.marqueur("piste", "SM_Lane", p, couleur, eclat));
      }
      const flash = feedback?.flash(lane, t) ?? 0;
      if (flash > 0) {
        const p = pose(
          this.layout.laneX(lane, this.track, affichee),
          0.05,
          0,
          euler(0, 0, 0),
          0.8 * this.config.laneSpacing * (1 + 0.4 * (1 - flash)),
          0.06,
          0.35,
        );
        sortie.push(this.marqueur("eclat", "SM_NoteTap", p, couleur, FLASH_GLOW * flash));
      }
    }
    // La ligne de frappe couvre les fils écartés : de l'un à l'autre, plus une demi-bande.
    const largeur = 2 * this.layout.outerX + 0.8 * this.config.laneSpacing;
    const ligne = pose(0, 0, 0, euler(0, 0, 0), largeur / HIT_LINE_WIDTH, 1, 1);
    const couleur = feedback?.rewinding ? this.theme.rewindColor : BLANC;
    sortie.push(this.marqueur("ligne", "SM_HitLine", ligne, couleur, this.theme.markerGlow * (1 + 0.6 * pulsation)));
  }

  private peint(
    role: Role,
    asset: string,
    index: number,
    p: Pose,
    token: ThemeColor,
    look: NoteLook,
    mood: NoteSlots.NoteMood,
    legacy: ThemeColor,
    legacyGlow: number,
  ): Placement {
    return { asset, role, index, pose: p, slots: true, token, look, mood, legacy, legacyGlow };
  }

  /** Un objet peint d'un bloc, sans slots. */
  private marqueur(role: Role, asset: string, p: Pose, couleur: ThemeColor, eclat: number): Placement {
    return { asset, role, index: -1, pose: p, slots: false, token: couleur, look: NORMAL, mood: "normal", legacy: couleur, legacyGlow: eclat };
  }
}

/** Facteur d'éclat des pistes et du fil : pulsation des temps, Euphoria, Rewind. */
function eclatDesPistes(feedback: HighwayFeedback | null, t: number): number {
  const eclat = 1 + 1.5 * (feedback?.beatPulse(t) ?? 0);
  if (feedback?.euphoria) {
    return eclat * 4;
  }
  return feedback?.rewinding ? eclat * 0.3 : eclat;
}

function melanger(a: ThemeColor, b: ThemeColor, t: number): ThemeColor {
  return new ThemeColor(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
}
