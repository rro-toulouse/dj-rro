// Où dessiner les Notes, les Zones, le Crossfader et le fil des Stems pour une position affichée
// (PRD M7b, #154 ; PRD M9). Logique pure : la
// scène pose les objets.
//
// Repère du highway, celui de Unity : X vers la droite (Green à gauche, Blue à droite), Z de la ligne
// de frappe (0) vers le bout (`length`), en unités de la scène.

import { CrossfadeTrack, type WireJoint, type WirePoint } from "./crossfade-track";
import type { CrossfaderZone, Lane, Note, ScratchDirection, Zone, ZoneKind } from "./timeline";
import * as ZonePlate from "./zone-plate";

/** Réglages du highway. */
export interface HighwayConfig {
  /** Durée de Notes visibles avant la ligne de frappe, en secondes : règle la vitesse de défilement. */
  lookaheadSeconds: number;
  /** Durée encore visible après la ligne de frappe, en secondes. */
  behindSeconds: number;
  /** Longueur du highway, en unités de la scène, entre la ligne de frappe et le bout. */
  length: number;
  /** Écart entre deux Lanes, en unités de la scène. */
  laneSpacing: number;
  /** Écart vers l'extérieur du fil d'un Stem quand le Crossfader est attendu de son côté (PRD M9
   * §2.1), en unités de la scène. */
  crossfadeShift: number;
}

export const DEFAULT_HIGHWAY_CONFIG: Readonly<HighwayConfig> = {
  lookaheadSeconds: 2,
  behindSeconds: 0.25,
  length: 20,
  laneSpacing: 1,
  crossfadeShift: 0.6,
};

/** Un segment du fil d'un Stem, de `a` à `b` : plein, ou tiret d'un pointillé (N9, #229). */
export interface WireSegment {
  a: WirePoint;
  b: WirePoint;
  dashed: boolean;
}

/** `chord` : barre de liaison d'un accord, de `fromX` (Lane la plus à gauche) à `x` (la plus à
 * droite). `freestyle` : repère de crossfade freestyle (N16), sur le fil de la Lane visée, pointé
 * depuis le centre. */
export type HighwayItemKind = "tap" | "scratch" | "crossfade" | "spike" | "zone" | "chord" | "freestyle";

/** Un élément visible du highway : où le dessiner. `x` est l'abscisse (Lane ou cible du
 * Crossfader), `zStart` et `zEnd` la profondeur depuis la ligne de frappe, bornées à la fenêtre. */
export interface HighwayItem {
  kind: HighwayItemKind;
  /** Index de la Note, ou de la Zone, dans la liste donnée à `visible`. */
  index: number;
  x: number;
  zStart: number;
  zEnd: number;
  lane: Lane;
  direction: ScratchDirection;
  zoneKind: ZoneKind;
  /** Abscisse d'où part le geste d'un crossfade ou d'un spike : le Crossfader attendu juste avant. */
  fromX: number;
}

/** Un élément, avec les valeurs par défaut de `HighwayItem` en C#. */
export function highwayItem(
  kind: HighwayItemKind,
  index: number,
  x: number,
  zStart: number,
  zEnd: number,
  o: { lane?: Lane; direction?: ScratchDirection; zoneKind?: ZoneKind; fromX?: number } = {},
): HighwayItem {
  return {
    kind,
    index,
    x,
    zStart,
    zEnd,
    lane: o.lane ?? "green",
    direction: o.direction ?? "up",
    zoneKind: o.zoneKind ?? "scratch",
    fromX: o.fromX ?? 0,
  };
}

const FRAMES_PER_SECOND = 48_000;
const EPS = 1e-4;

/** Bit d'une Lane, pour compter les Lanes d'un accord. */
const BIT_LANE: Record<Lane, number> = { green: 1, blue: 2, red: 4, all: 8 };

export class HighwayLayout {
  /** Tirets du fil pendant une Zone de crossfade freestyle (N9) : `DASH_LENGTH` de long tous les
   * `DASH_PERIOD`, calés sur l'entrée de la Zone pour défiler avec elle. */
  static readonly DASH_LENGTH = 0.3;
  static readonly DASH_PERIOD = 0.5;

  readonly config: Readonly<HighwayConfig>;
  private readonly lookaheadFrames: number;
  private readonly behindFrames: number;

  constructor(config: Partial<HighwayConfig> = {}) {
    this.config = { ...DEFAULT_HIGHWAY_CONFIG, ...config };
    this.lookaheadFrames = this.config.lookaheadSeconds * FRAMES_PER_SECOND;
    this.behindFrames = this.config.behindSeconds * FRAMES_PER_SECOND;
  }

  /** Position affichée : la Song Position avancée de l'offset vidéo. Un écran en retard (offset
   * positif) voit donc les Notes plus tôt. */
  static displayPosition(songPositionFrames: number, videoOffsetUs: number): number {
    return songPositionFrames + Math.round((videoOffsetUs * FRAMES_PER_SECOND) / 1_000_000);
  }

  /** Profondeur d'une position de la Timeline : 0 sur la ligne de frappe, `length` au bout de
   * l'anticipation, négative une fois passée. */
  z(frames: number, displayFrames: number): number {
    return ((frames - displayFrames) / this.lookaheadFrames) * this.config.length;
  }

  /** Abscisse d'un fil écarté : la Lane plus le décalage de crossfade. */
  get outerX(): number {
    return this.config.laneSpacing + this.config.crossfadeShift;
  }

  /** Abscisse d'une Lane : Green à gauche, Red au centre, Blue à droite, `all` au centre. Avec une
   * piste de crossfade, à la position `frames` : les fils Green et Blue s'écartent quand le
   * Crossfader est attendu de leur côté (PRD M9 §2.1). */
  laneX(lane: Lane, track?: CrossfadeTrack | null, frames = 0): number {
    return track ? this.wireX(lane, track.expected(frames)) : this.restX(lane);
  }

  /** Abscisse d'une cible du Crossfader : sur le fil Green écarté à gauche, au centre, sur le fil
   * Blue écarté à droite. */
  targetX(zone: CrossfaderZone): number {
    return zone === "green" ? -this.outerX : zone === "blue" ? this.outerX : 0;
  }

  /** Abscisse du marqueur du Crossfader pour une position dans [−1 ; +1] : sur un fil écarté aux
   * butées. */
  crossfaderX(position: number): number {
    return position * this.outerX;
  }

  private restX(lane: Lane): number {
    return lane === "green" ? -this.config.laneSpacing : lane === "blue" ? this.config.laneSpacing : 0;
  }

  /** Abscisse d'une Lane pour un Crossfader attendu. */
  private wireX(lane: Lane, attendu: CrossfaderZone): number {
    if (lane === "green") {
      return attendu === "green" ? -this.outerX : -this.config.laneSpacing;
    }
    if (lane === "blue") {
      return attendu === "blue" ? this.outerX : this.config.laneSpacing;
    }
    return this.restX(lane);
  }

  /** Remplace `points` par le tracé du fil de `lane` entre la ligne de frappe et le bout du
   * highway : une marche carrée par crossfade, une pointe par spike. */
  wire(lane: Lane, track: CrossfadeTrack, displayFrames: number, points: WirePoint[]): void {
    points.length = 0;
    const fin = displayFrames + Math.trunc(this.lookaheadFrames);
    const bord = displayFrames - this.lookaheadFrames;
    const horizon = fin + this.lookaheadFrames;
    const morceaux = track.pieces;
    const trace: WirePoint[] = [];
    let premier = track.indexAt(displayFrames);
    // Une pointe commencée avant la ligne a besoin du morceau qui la précède.
    if (morceaux[premier].isSpike && premier > 0) {
      premier--;
    }
    for (let i = premier; i < morceaux.length && morceaux[i].start <= fin; i++) {
      const morceau = morceaux[i];
      const x = this.wireX(lane, morceau.target);
      if (morceau.isSpike) {
        trace.push({ z: this.z((morceau.start + track.endOf(i)) / 2, displayFrames), x });
      } else {
        trace.push({ z: this.z(Math.max(bord, morceau.start), displayFrames), x });
        trace.push({ z: this.z(Math.min(horizon, track.endOf(i)), displayFrames), x });
      }
    }
    couper(trace, 0, this.config.length, points);
    simplifier(points);
  }

  /** Remplace `joints` par les nœuds d'un tracé de fil (`wire`) : un à chaque angle de marche (un
   * des deux traits qui s'y croisent va en travers) et un sur chaque pointe de spike (les deux
   * traits vont en biais). Le pied d'une pointe, entre un trait droit et un biais, et les bouts du
   * tracé n'en ont pas. */
  static wireJoints(wire: readonly WirePoint[], joints: WireJoint[]): void {
    joints.length = 0;
    for (let i = 1; i + 1 < wire.length; i++) {
      const [a, b, c] = [wire[i - 1], wire[i], wire[i + 1]];
      const travers = b.z - a.z < EPS || c.z - b.z < EPS;
      const biais = Math.abs(b.x - a.x) > EPS && Math.abs(c.x - b.x) > EPS;
      if (travers) {
        joints.push({ z: b.z, x: b.x, isSpike: false });
      } else if (biais) {
        joints.push({ z: b.z, x: b.x, isSpike: true });
      }
    }
  }

  /** Ajoute à `items` les Notes, les accords puis les Zones visibles à `displayFrames` : ceux qui
   * recouvrent la fenêtre [affichée − behindSeconds ; affichée + lookaheadSeconds]. Avec une piste
   * de crossfade, les Notes et Zones Green et Blue suivent leur fil. */
  visible(
    notes: readonly Note[],
    zones: readonly Zone[],
    displayFrames: number,
    items: HighwayItem[],
    track?: CrossfadeTrack | null,
  ): void {
    const debut = displayFrames - Math.trunc(this.behindFrames);
    const fin = displayFrames + Math.trunc(this.lookaheadFrames);
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (n.endFrames < debut || n.startFrames > fin) {
        continue;
      }
      const [zStart, zEnd] = this.borner(n.startFrames, n.endFrames, displayFrames);
      switch (n.kind) {
        case "tap":
        case "scratch":
          items.push(
            highwayItem(n.kind, i, this.laneX(n.lane, track, n.startFrames), zStart, zEnd, {
              lane: n.lane,
              direction: n.kind === "scratch" ? n.direction : "up",
            }),
          );
          break;
        case "crossfade":
        case "spike": {
          const depart = track ? this.targetX(track.expected(n.startFrames - 1)) : 0;
          items.push(highwayItem(n.kind, i, this.targetX(n.target), zStart, zEnd, { fromX: depart }));
          break;
        }
        case "freestyle": {
          // Sur le fil visé, là où il est au début du repère ; fromX au centre : le chevron pointe
          // vers la Lane visée.
          const visee: Lane = n.target === "green" ? "green" : n.target === "blue" ? "blue" : "red";
          items.push(highwayItem("freestyle", i, this.laneX(visee, track, n.startFrames), zStart, zEnd, { lane: visee }));
          break;
        }
      }
    }
    this.ajouterAccords(notes, debut, fin, displayFrames, track, items);
    // Une Zone s'arrête à la ligne de frappe : elle ne dépasse pas derrière, comme les Lanes. Une
    // Zone Green ou Blue est coupée là où son fil fait une marche.
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (z.endFrames <= displayFrames || z.startFrames > fin) {
        continue;
      }
      // Les Zones du Crossfader sont posées sur la Lane Red (ZonePlate, #229).
      const lane = ZonePlate.shape(z.kind, z.lane, this.config).lane;
      if (!track || (lane !== "green" && lane !== "blue")) {
        this.ajouterZone(items, i, z, lane, z.startFrames, z.endFrames, this.restX(lane), displayFrames);
        continue;
      }
      let depuis = z.startFrames;
      let x = this.laneX(lane, track, depuis);
      const morceaux = track.pieces;
      for (let m = track.indexAt(z.startFrames) + 1; m < morceaux.length && morceaux[m].start < z.endFrames; m++) {
        const suivant = this.wireX(lane, morceaux[m].target);
        if (suivant === x) {
          continue;
        }
        this.ajouterZone(items, i, z, lane, depuis, morceaux[m].start, x, displayFrames);
        depuis = morceaux[m].start;
        x = suivant;
      }
      this.ajouterZone(items, i, z, lane, depuis, z.endFrames, x, displayFrames);
    }
  }

  /** Une barre de liaison par accord visible : des taps ou scratchs de même début sur au moins deux
   * Lanes (PRD M9 §2.2). Son index est celui de la première Note de l'accord. */
  private ajouterAccords(
    notes: readonly Note[],
    debut: number,
    fin: number,
    displayFrames: number,
    track: CrossfadeTrack | null | undefined,
    items: HighwayItem[],
  ): void {
    const accords = new Map<number, { index: number; gauche: number; droite: number; lanes: number; vues: number }>();
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if ((n.kind !== "tap" && n.kind !== "scratch") || n.startFrames < debut || n.startFrames > fin) {
        continue;
      }
      const x = this.laneX(n.lane, track, n.startFrames);
      const bit = BIT_LANE[n.lane];
      const a = accords.get(n.startFrames);
      if (a === undefined) {
        accords.set(n.startFrames, { index: i, gauche: x, droite: x, lanes: bit, vues: 1 });
      } else {
        a.vues += (a.lanes & bit) === 0 ? 1 : 0;
        a.lanes |= bit;
        a.gauche = Math.min(a.gauche, x);
        a.droite = Math.max(a.droite, x);
      }
    }
    for (const [debutAccord, a] of accords) {
      if (a.vues < 2) {
        continue;
      }
      const [z] = this.borner(debutAccord, debutAccord, displayFrames);
      items.push(highwayItem("chord", a.index, a.droite, z, z, { lane: "all", fromX: a.gauche }));
    }
  }

  private ajouterZone(
    items: HighwayItem[],
    index: number,
    zone: Zone,
    lane: Lane,
    debut: number,
    fin: number,
    x: number,
    displayFrames: number,
  ): void {
    if (fin <= displayFrames || debut > displayFrames + Math.trunc(this.lookaheadFrames)) {
      return;
    }
    const [zStart, zEnd] = this.borner(debut, fin, displayFrames, 0);
    items.push(highwayItem("zone", index, x, zStart, zEnd, { lane, zoneKind: zone.kind }));
  }

  /** Remplace `gates` par les profondeurs des barres (SM_ZoneGate) d'un morceau de Zone posé par
   * `visible` : l'entrée sur le morceau qui commence la Zone, la sortie sur celui qui la finit, et
   * seulement dans la fenêtre (une Zone commencée n'a pas de barre retenue à la ligne de frappe). */
  gates(zone: Zone, piece: HighwayItem, displayFrames: number, gates: number[]): void {
    gates.length = 0;
    if (!ZonePlate.shape(zone.kind, zone.lane, this.config).gates) {
      return;
    }
    const entree = this.z(zone.startFrames, displayFrames);
    if (entree >= 0 && entree <= this.config.length && Math.abs(piece.zStart - entree) < EPS) {
      gates.push(entree);
    }
    const sortie = this.z(zone.endFrames, displayFrames);
    if (sortie >= 0 && sortie <= this.config.length && Math.abs(piece.zEnd - sortie) < EPS) {
      gates.push(sortie);
    }
  }

  /** Remplace `segments` par les segments du tracé `trace` d'un fil (`wire`) : pleins, sauf pendant
   * une Zone de crossfade freestyle où le fil passe en pointillés pour dire « libre » (N9, #229). */
  wireSegments(trace: readonly WirePoint[], zones: readonly Zone[], displayFrames: number, segments: WireSegment[]): void {
    segments.length = 0;
    const libres = zones
      .filter((zone) => zone.kind === "freestyle-crossfade")
      .map((zone) => ({ debut: this.z(zone.startFrames, displayFrames), fin: this.z(zone.endFrames, displayFrames) }))
      .sort((a, b) => a.debut - b.debut);
    for (let i = 0; i + 1 < trace.length; i++) {
      const [a, b] = [trace[i], trace[i + 1]];
      if (b.z - a.z < EPS) {
        // Marche en travers : toujours pleine.
        segments.push({ a, b, dashed: false });
        continue;
      }
      let z = a.z;
      for (const { debut, fin } of libres) {
        if (fin <= z || debut >= b.z) {
          continue;
        }
        const bas = Math.max(z, debut);
        const haut = Math.min(b.z, fin);
        if (bas - z > EPS) {
          segments.push({ a: interpoler(a, b, z), b: interpoler(a, b, bas), dashed: false });
        }
        const periode = HighwayLayout.DASH_PERIOD;
        for (let k = Math.floor((bas - debut) / periode); debut + k * periode < haut - EPS; k++) {
          const t = debut + k * periode;
          const d = Math.max(bas, t);
          const f = Math.min(haut, t + HighwayLayout.DASH_LENGTH);
          if (f - d > EPS) {
            segments.push({ a: interpoler(a, b, d), b: interpoler(a, b, f), dashed: true });
          }
        }
        z = haut;
      }
      if (b.z - z > EPS) {
        segments.push({ a: interpoler(a, b, z), b, dashed: false });
      }
    }
  }

  /** Profondeurs d'un intervalle, bornées à la fenêtre visible, ou à `min` s'il est donné. */
  private borner(start: number, end: number, displayFrames: number, min?: number): [number, number] {
    const bas = min ?? -((this.config.behindSeconds / this.config.lookaheadSeconds) * this.config.length);
    const haut = this.config.length;
    return [
      Math.max(bas, Math.min(haut, this.z(start, displayFrames))),
      Math.max(bas, Math.min(haut, this.z(end, displayFrames))),
    ];
  }
}

/** Ajoute à `sortie` la partie d'un tracé comprise entre deux profondeurs. */
function couper(trace: readonly WirePoint[], bas: number, haut: number, sortie: WirePoint[]): void {
  for (let i = 0; i + 1 < trace.length; i++) {
    const [a, b] = [trace[i], trace[i + 1]];
    if (b.z < bas || a.z > haut) {
      continue;
    }
    sortie.push(a.z >= bas ? a : interpoler(a, b, bas));
    sortie.push(b.z <= haut ? b : interpoler(a, b, haut));
  }
}

function interpoler(a: WirePoint, b: WirePoint, z: number): WirePoint {
  if (b.z === a.z) {
    return { z, x: b.x };
  }
  const t = (z - a.z) / (b.z - a.z);
  return { z, x: a.x + t * (b.x - a.x) };
}

/** Retire les points répétés et ceux qui ne font qu'allonger un trait droit. */
function simplifier(points: WirePoint[]): void {
  let i = 1;
  while (i < points.length) {
    if (Math.abs(points[i].z - points[i - 1].z) < EPS && Math.abs(points[i].x - points[i - 1].x) < EPS) {
      points.splice(i, 1);
    } else {
      i++;
    }
  }
  i = 1;
  while (i + 1 < points.length) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const croise = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    if (Math.abs(croise) < EPS && b.z >= a.z - EPS && b.z <= c.z + EPS) {
      points.splice(i, 1);
    } else {
      i++;
    }
  }
}
