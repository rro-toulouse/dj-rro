// Plan du highway pour une frame (PRD M14, ticket 3) : la liste des assets à poser, avec leur pose
// (repère de Unity) et leur peinture, et les traits dessinés par code (traits.ts, ADR 0022).
// Logique pure, sans Three.js : les vues (vues.ts) appliquent le plan aux objets de la scène.
//
// Le highway a trois Fils, un par Lane : Green et Blue s'écartent avec le Crossfader attendu (PRD M9
// §2.1), Red reste droit. Les Notes, les accords, les Zones, les phrases Euphoria, les traînées et
// le retour visuel des jugements (HighwayFeedback) s'y ajoutent.

import { CrossfadeTrack, type WirePoint } from "../highway/crossfade-track";
import { HighwayFraming } from "../highway/highway-framing";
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
import type { Lane, Note, Tempo, Zone } from "../highway/timeline";
import * as ZoneGlyph from "../highway/zone-glyph";
import * as ZonePlate from "../highway/zone-plate";
import { PREROLL, traitsDeLAlignement, type Alignement } from "./alignement";
import { onde, SANS_EFFETS, traitsDesEtincelles, type EffetsEcran } from "./effets";
import { aSonGeste, AU_REPOS, traitsDesRails, traitsDuGeste, type Gestes } from "./gestes-de-zone";
import { repereVisible, traitsDeLaLigne, traitsDuRepereIsole, type VueDeLaLigne } from "./ligne-ideale";
import { euler, type Pose } from "./repere";
import { jetonElement, jetonZone, pose, poseElement, posePoint, poseSegment, PLATE_WIDTH, ZONE_TOP_Y } from "./pose";
import { melanger, PART_COUPEE, gainDeCoupe, traitDeFrappe, traitDuRail, traitsDesAnneaux, traitsDesBrins, traitsDesTemps, traitsDuFil, traitsDuSignal, eclair, pincer, vibration, vibrationDesCoups, type LectureStems, type Trait, Z_RAIL } from "./traits";

/**
 * Rôle d'un objet du highway :
 * - `note` : une Note (palet ou chevron), qui compte parmi les Notes rendues ;
 * - `accord`, `zone` : barre d'accord et plaque de Zone ;
 * - `trainee` : segment et pièce d'une traînée ;
 * - `icone`, `barre` : habillage des Zones ; `euphoria` : rails et portiques ;
 * - `eclat` : éclat d'une Note réussie ; `crossfader` : le marqueur du Crossfader.
 */
export type Role =
  | "note"
  | "accord"
  | "zone"
  | "trainee"
  | "icone"
  | "barre"
  | "euphoria"
  | "eclat"
  | "crossfader";

/** Un asset posé et peint. Avec `slots`, ses slots M_Body, M_Edge, M_Core et M_Fill sont peints par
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

/** Le plan d'une frame : les objets à poser, les traits à dessiner et les Notes rendues (index). */
export interface Plan {
  placements: Placement[];
  traits: Trait[];
  notes: number[];
  effets: EffetsEcran;
}

/** L'ouverture du filtre de l'Euphoria et la teinte du Rewind à une frame, de 0 à 1 (euphorie.ts). */
export interface Niveaux {
  euphorie: number;
  rembobinage: number;
}

const SANS_NIVEAUX: Niveaux = { euphorie: 0, rembobinage: 0 };

const BLANC = new ThemeColor(1, 1, 1);
/** Un Fil terni par une Note ratée tire vers ce gris et perd cette part de son éclat. */
const GRIS = new ThemeColor(0.35, 0.35, 0.35);
const PART_TERNIE = 0.75;
const NORMAL: NoteLook = { visible: true, glow: 1, missed: false };
/** L'état « Ratée » d'une Note manquée (§1.5), pour les pièces d'une phrase Euphoria ratée. */
const RATEE: NoteLook = { visible: true, glow: HighwayFeedback.DIM_GLOW, missed: true };
const LANES: readonly Lane[] = ["green", "red", "blue"];
const FILS = ["green", "red", "blue"] as const;

/** Intensité de l'éclat d'une Note réussie. */
export const FLASH_GLOW = 4;
/** Éclat des Fils, relatif à noteGlow : au-delà, leur halo voile le noir sur les temps. */
const PART_FIL = 0.75;
/** Éclat des Fils et des Zones pendant un Rewind, relatif à leur éclat. */
const PART_REWIND = 0.3;
/** Éclat du rail du Crossfader, relatif à celui de son marqueur. */
const PART_RAIL = 0.08;
/** Hauteur du centre d'un segment de traînée et de ses pièces. */
const TAIL_Y = 0.015;
const TAIL_PIECE_Y = 0.02;
/** Côté de SM_ZoneGate. */
const GATE_SIDE = 0.04;
/** Icône d'entrée de Zone : côté et inclinaison vers l'arrière, en degrés. */
const ICON_SIZE = 0.6;
const ICON_TILT = 20;
/** Les assets que le plan peut poser : ceux de public/art/Highway, chargés au lancement. */
export const ASSETS_HIGHWAY: readonly string[] = [
  "SM_Chevron",
  "SM_ChevronDouble",
  "SM_ChevronSpike",
  "SM_ChordLink",
  "SM_Crossfader",
  "SM_EuphoriaGate",
  "SM_EuphoriaGateLow",
  "SM_EuphoriaRail",
  "SM_IconCentre",
  "SM_NoteScratch",
  "SM_NoteTap",
  "SM_NoteTapDiamond",
  "SM_NoteTapTall",
  "SM_TailJoint",
  "SM_TailStop",
  "SM_TailStraight",
  "SM_TailZigzag",
  "SM_ZoneGate",
  "SM_ZonePlate",
];

export class PlanHighway {
  readonly layout: HighwayLayout;
  readonly track: CrossfadeTrack;
  private readonly items: HighwayItem[] = [];
  private readonly trace: WirePoint[] = [];
  private readonly segmentsFil: WireSegment[] = [];
  private readonly zigzag: WirePoint[] = [];
  private readonly portes: number[] = [];
  private readonly piecesEuphoria: EuphoriaGlyph.EuphoriaPiece[] = [];

  constructor(
    readonly notes: readonly Note[],
    readonly zones: readonly Zone[],
    readonly theme: Theme,
    config: Partial<HighwayConfig> = {},
    readonly tempos: readonly Tempo[] = [],
  ) {
    this.layout = new HighwayLayout(config);
    this.track = new CrossfadeTrack(notes, zones);
  }

  private get config(): Readonly<HighwayConfig> {
    return this.layout.config;
  }

  /** Le highway au départ d'une Partie : les ondes des menus en chemin vers les Fils. La ligne de
   * frappe, ses anneaux et le Signal à l'horizon arrivent sur la fin ; les Notes et les Zones
   * attendent que les Fils soient en place. */
  private aligner(affichee: number, alignement: Alignement, stems: LectureStems | null): Plan {
    const plan: Plan = { placements: [], traits: [], notes: [], effets: SANS_EFFETS };
    const { length, lookaheadSeconds, behindSeconds } = this.config;
    const cadrage = new HighwayFraming(this.config).for(alignement.aspect);
    const arriere = -(behindSeconds / lookaheadSeconds) * length;
    // Les ondes au repos continuent d'onduler avec la Song Position.
    const ondes = { ...alignement.ondes, temps: alignement.ondes.temps + (affichee + PREROLL) / 48_000 };
    const fin = Math.max(0, (alignement.k - 0.7) / 0.3);
    for (const lane of FILS) {
      const x = this.layout.laneX(lane, this.track, affichee);
      const couleur = this.theme.lane(lane);
      traitsDeLAlignement(lane, { ...alignement, ondes }, cadrage, () => x, arriere, length, couleur, this.theme.noteGlow * PART_FIL, plan.traits);
      if (fin > 0) {
        traitsDesAnneaux(lane, x, couleur, this.theme.noteGlow * fin, BLANC, plan.traits);
        if (stems?.signal) {
          traitsDuSignal(lane, stems, length, couleur, plan.traits, fin);
        }
      }
    }
    if (fin > 0) {
      plan.traits.push(traitDeFrappe((this.layout.outerX + 0.4 * this.config.laneSpacing) * fin, BLANC, this.theme.markerGlow * 0.6 * fin));
    }
    return plan;
  }

  /** Le plan pour une Song Position, un offset vidéo et une position du Crossfader. Avec
   * `feedback`, le retour visuel des jugements à l'instant `timeSeconds` ; avec `stems`, les Fils et le
   * Signal bougent ; avec `alignement`, le départ d'une Partie ; `niveaux`, l'Euphoria et le
   * Rewind ; `gestes`, ce que fait le joueur, que suivent les Zones. */
  composer(
    songPositionFrames: number,
    videoOffsetUs: number,
    crossfaderPosition: number,
    feedback: HighwayFeedback | null,
    timeSeconds: number,
    stems: LectureStems | null = null,
    alignement: Alignement | null = null,
    niveaux: Niveaux = SANS_NIVEAUX,
    gestes: Gestes = AU_REPOS,
  ): Plan {
    const affichee = HighwayLayout.displayPosition(songPositionFrames, videoOffsetUs);
    if (alignement) {
      return this.aligner(affichee, alignement, stems);
    }
    const plan: Plan = { placements: [], traits: [], notes: [], effets: SANS_EFFETS };
    const ambiance = NoteSlots.mood(feedback?.rewinding ?? false);
    this.items.length = 0;
    this.layout.visible(this.notes, this.zones, affichee, this.items, this.track);
    const zonesHabillees = new Set<number>();
    for (const item of this.items) {
      // Une phrase Euphoria n'a pas de plaque : ses rails et ses portiques la balisent.
      if (item.kind === "zone" && EuphoriaGlyph.is(item.zoneKind)) {
        continue;
      }
      if (item.kind === "zone" && !ZonePlate.shape(item.zoneKind, item.lane, this.config).plate) {
        this.barres(item, affichee, ambiance, plan.placements);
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
        this.habillerZone(item, ambiance, zonesHabillees, plan.placements);
        this.barres(item, affichee, ambiance, plan.placements);
      }
    }
    // La ligne idéale dessine les repères freestyle (gestesDesZones) : ce sont aussi des Notes rendues.
    this.notes.forEach((n, i) => {
      if (n.kind === "freestyle" && repereVisible(this.layout, n.startFrames, affichee)) {
        plan.notes.push(i);
      }
    });
    this.euphoria(affichee, feedback?.phraseRatee ?? -1, ambiance, plan.placements);
    plan.placements.push(
      this.marqueur("crossfader", "SM_Crossfader", posePoint(this.layout.crossfaderX(crossfaderPosition), 0.03, Z_RAIL), BLANC, this.theme.markerGlow),
    );
    this.dessiner(affichee, crossfaderPosition, feedback, timeSeconds, stems, niveaux.euphorie, plan.traits);
    this.gestesDesZones(affichee, gestes, feedback, timeSeconds, stems?.calme ?? false, plan.traits);
    this.eclats(feedback, timeSeconds, affichee, plan.placements);
    if (feedback) {
      plan.effets = this.effets(feedback, timeSeconds, affichee, stems?.calme ?? false, niveaux, plan.traits);
    }
    return plan;
  }

  /** Les étincelles des coups récents, et ce qu'ils font à l'image : ondes de choc et glitch, qu'un
   * mouvement réduit supprime. */
  private effets(feedback: HighwayFeedback, t: number, affichee: number, calme: boolean, niveaux: Niveaux, sortie: Trait[]): EffetsEcran {
    const effets: EffetsEcran = { ondes: [], glitch: calme ? 0 : feedback.glitch(t), ...niveaux, pulsation: feedback.beatPulse(t), calme };
    for (const coup of feedback.coups(t)) {
      const lane = FILS.find((l) => l === coup.lane);
      if (!lane) {
        continue;
      }
      const x = this.layout.laneX(lane, this.track, affichee);
      traitsDesEtincelles(coup, x, this.theme.lane(lane), BLANC, calme, sortie);
      const choc = calme ? null : onde(coup, x);
      if (choc) {
        effets.ondes.push(choc);
      }
    }
    return effets;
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
    } else {
      poser(piece, posePoint(item.x, TAIL_PIECE_Y, item.zEnd));
    }
  }

  /** Les rails des Zones dont le code dessine le geste, et ce geste : à l'entrée de la Zone, puis sur
   * la ligne de frappe tant qu'elle dure. Un Rewind les éteint comme les Fils. */
  private gestesDesZones(affichee: number, gestes: Gestes, feedback: HighwayFeedback | null, t: number, calme: boolean, sortie: Trait[]): void {
    const eclat = this.theme.noteGlow * (feedback?.rewinding ? PART_REWIND : 1);
    const largeur = (item: HighwayItem) => ZonePlate.shape(item.zoneKind, item.lane, this.config).width;
    const posees = new Set<number>();
    const ligne: VueDeLaLigne = { layout: this.layout, track: this.track, notes: this.notes, affichee, couleur: this.theme.crossfade, eclat, t, calme };
    for (const n of this.notes) {
      if (n.kind === "freestyle" && repereVisible(this.layout, n.startFrames, affichee) && !this.zones.some((z) => z.kind === "freestyle-crossfade" && z.startFrames <= n.startFrames && n.startFrames < z.endFrames)) {
        traitsDuRepereIsole(n, ligne, sortie);
      }
    }
    for (const item of this.items) {
      if (item.kind === "zone" && item.zoneKind === "freestyle-crossfade") {
        const zone = this.zones[item.index];
        const debut = zone.startFrames <= affichee ? Z_RAIL : item.zStart;
        traitsDesRails("all", item.x, debut, item.zEnd, largeur(item), ligne.couleur, eclat, sortie);
        traitsDeLaLigne(zone, ligne, sortie);
        continue;
      }
      if (item.kind !== "zone" || !aSonGeste(item.zoneKind)) {
        continue;
      }
      const couleur = jetonZone(item, this.theme, this.config);
      traitsDesRails(item.lane, item.x, item.zStart, item.zEnd, largeur(item), couleur, eclat, sortie);
      // Le premier morceau visible porte le geste.
      if (posees.has(item.index)) {
        continue;
      }
      posees.add(item.index);
      const { startFrames } = this.zones[item.index];
      const posee = startFrames <= affichee;
      const z = posee ? 0 : this.layout.z(startFrames, affichee);
      traitsDuGeste({ kind: item.zoneKind, lane: item.lane, x: item.x, z, posee, largeur: largeur(item) }, gestes, couleur, eclat, t, calme, sortie);
    }
  }

  /** Icône à l'entrée d'une Zone de centre forcé, sur son premier morceau visible. */
  private habillerZone(
    item: HighwayItem,
    ambiance: NoteSlots.NoteMood,
    habillees: Set<number>,
    sortie: Placement[],
  ): void {
    const icone = ZoneGlyph.icon(item.zoneKind);
    const asset = ZoneGlyph.iconAsset(icone);
    if (asset === null || habillees.has(item.index)) {
      return;
    }
    habillees.add(item.index);
    const token = this.theme.crossfade;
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

  /** Les traits du highway : lignes de temps, Fils, ligne de frappe et anneaux, selon le
   * retour visuel : pulsation des temps, Euphoria, Rewind. */
  private dessiner(
    affichee: number,
    crossfader: number,
    feedback: HighwayFeedback | null,
    t: number,
    stems: LectureStems | null,
    euphorie: number,
    sortie: Trait[],
  ): void {
    const pulsation = feedback?.beatPulse(t) ?? 0;
    const demi = this.layout.outerX + 0.4 * this.config.laneSpacing;
    traitsDesTemps(this.layout, this.tempos, affichee, demi, BLANC, sortie);
    const eclat = this.theme.noteGlow * PART_FIL * eclatDesPistes(feedback, t);
    const coups = feedback?.coups(t) ?? [];
    for (const lane of FILS) {
      const ages = coups.filter((c) => c.lane === lane).map((c) => c.age);
      const terne = feedback?.terne(lane, t) ?? 0;
      const couleur = this.theme.lane(lane);
      const part = PART_COUPEE + (1 - PART_COUPEE) * gainDeCoupe(lane, crossfader);
      this.layout.wire(lane, this.track, affichee, this.trace);
      this.layout.wireSegments(this.trace, lane === "red" ? [] : this.zones, affichee, this.segmentsFil);
      const arriere = -(this.config.behindSeconds / this.config.lookaheadSeconds) * this.config.length;
      const duStem = stems && vibration(lane, stems, this.config.length);
      const desCoups = vibrationDesCoups(lane, ages, feedback?.tenue(lane) ?? false, t, stems?.calme ?? false, this.config.length);
      const libre = duStem && desCoups ? (z: number) => duStem(z) + desCoups(z) : (duStem ?? desCoups);
      const posees = this.items.filter((i) => i.lane === lane && (i.kind === "tap" || i.kind === "scratch") && (feedback?.look(i.index).visible ?? true));
      const pince = libre && pincer(libre, posees.map((i) => i.zStart));
      // Sous la ligne idéale d'une Zone freestyle, le Fil Red reste immobile : il passerait par-dessus.
      const calmes = lane === "red" ? this.items.filter((i) => i.kind === "zone" && i.zoneKind === "freestyle-crossfade") : [];
      const vibre = pince && ((z: number) => (calmes.some((i) => z >= i.zStart && z <= i.zEnd) ? 0 : pince(z)));
      const teinte = terne > 0 ? melanger(couleur, GRIS, terne) : couleur;
      const debut = sortie.length;
      traitsDuFil(lane, this.segmentsFil, arriere, teinte, eclat * part * (1 - PART_TERNIE * terne), this.theme, sortie, vibre, eclair(ages));
      if (euphorie > 0) {
        const brins = { ouverture: euphorie, pulsation, secondes: t, calme: stems?.calme ?? false };
        traitsDesBrins(sortie.slice(debut), couleur, this.theme.euphoriaColor, brins, sortie);
      }
      if (stems?.signal) {
        traitsDuSignal(lane, stems, this.config.length, this.theme.lane(lane), sortie);
      }
      const frappe = ages.reduce((f, age) => Math.max(f, Math.exp(-6 * age)), 0);
      traitsDesAnneaux(lane, this.layout.laneX(lane, this.track, affichee), couleur, this.theme.noteGlow * (1 + 0.6 * pulsation), BLANC, sortie, frappe);
    }
    sortie.push(traitDuRail(this.layout.outerX, BLANC, this.theme.markerGlow * PART_RAIL));
    const couleur = feedback?.rewinding ? this.theme.rewindColor : BLANC;
    sortie.push(traitDeFrappe(demi, couleur, this.theme.markerGlow * 0.6 * (1 + 0.6 * pulsation)));
  }

  /** L'éclat d'une Note réussie, sur le Fil de sa Lane. */
  private eclats(feedback: HighwayFeedback | null, t: number, affichee: number, sortie: Placement[]): void {
    for (const lane of LANES) {
      const flash = feedback?.flash(lane, t) ?? 0;
      if (flash > 0) {
        const p = pose(
          this.layout.laneX(lane, this.track, affichee),
          0.05,
          0,
          euler(0, 0, 0),
          0.8 * this.config.laneSpacing * (1 + 0.4 * (1 - flash)),
          0.12,
          0.16,
        );
        sortie.push(this.marqueur("eclat", "SM_NoteTap", p, this.theme.lane(lane), FLASH_GLOW * flash));
      }
    }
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

/** Facteur d'éclat des Fils : pulsation des temps, Euphoria, Rewind. */
function eclatDesPistes(feedback: HighwayFeedback | null, t: number): number {
  const eclat = 1 + 1.5 * (feedback?.beatPulse(t) ?? 0);
  if (feedback?.euphoria) {
    return eclat * 1.5;
  }
  return feedback?.rewinding ? eclat * PART_REWIND : eclat;
}
