// Décodage des Engine Events, du journal des commandes appliquées et du snapshot (thread principal), au format de
// docs/web/files-moteur.md.

/** Engine Event : `kind` (EVT_*), `arg` selon le `kind`, position en frames de Song Position. */
export interface EngineEvent {
  kind: number;
  arg: number;
  position: number;
}

/** L'Engine Event qui commence au mot `debut` de `mots`. */
export function lireEvent(mots: Int32Array, debut: number): EngineEvent {
  const vue = new DataView(mots.buffer, mots.byteOffset + debut * 4, 16);
  return {
    kind: vue.getUint32(0, true),
    arg: vue.getUint32(4, true),
    position: vue.getFloat64(8, true),
  };
}

/** Commande décodée (CMD_*), telle que le journal des commandes appliquées la rend : `at` y est
 * l'Output Clock de départ du bloc qui l'a appliquée. */
export interface Commande {
  kind: number;
  word: number;
  at: number;
  x: number;
  y: number;
  z: number;
}

/** La commande qui commence au mot `debut` de `mots`. */
export function lireCommande(mots: Int32Array, debut: number): Commande {
  const vue = new DataView(mots.buffer, mots.byteOffset + debut * 4, 32);
  return {
    kind: vue.getUint32(0, true),
    word: vue.getUint32(4, true),
    at: vue.getFloat64(8, true),
    x: vue.getFloat64(16, true),
    y: vue.getFloat32(24, true),
    z: vue.getFloat32(28, true),
  };
}

/** Snapshot du moteur, à la fin du dernier bloc rendu. Positions et durées en frames. */
export interface Snapshot {
  songPosition: number;
  outputClock: number;
  crossfaderPosition: number;
  platterSpeed: number;
  effectsParam: number;
  audioOffset: number;
  videoOffset: number;
  greenDeckPosition: number;
  greenDeckRate: number;
  blueDeckPosition: number;
  blueDeckRate: number;
  eventsDropped: number;
  commandsRejected: number;
  /** Latence de sortie appliquée, en frames. */
  outputLatency: number;
  /** STATE_* */
  state: number;
  /** OVERRIDE_*, 0 sans Override. */
  crossfaderOverride: number;
  /** 0 Green, 1 Centre, 2 Blue. */
  crossfaderZone: number;
  buttons: number;
  rewinding: boolean;
  /** 0 Play, 1 Scratch. */
  greenDeckMode: number;
  blueDeckMode: number;
  commandsPending: number;
}

/** Décode les 36 mots d'un snapshot lu par `SnapshotSab.lire`. */
export function lireSnapshot(mots: Int32Array): Snapshot {
  const vue = new DataView(mots.buffer, mots.byteOffset, 144);
  const f = (i: number) => vue.getFloat64(i * 8, true);
  const u = (i: number) => vue.getUint32(112 + i * 4, true);
  return {
    songPosition: f(0),
    outputClock: f(1),
    crossfaderPosition: f(2),
    platterSpeed: f(3),
    effectsParam: f(4),
    audioOffset: f(5),
    videoOffset: f(6),
    greenDeckPosition: f(7),
    greenDeckRate: f(8),
    blueDeckPosition: f(9),
    blueDeckRate: f(10),
    eventsDropped: f(11),
    commandsRejected: f(12),
    outputLatency: f(13),
    state: u(0),
    crossfaderOverride: u(1),
    crossfaderZone: u(2),
    buttons: u(3),
    rewinding: u(4) !== 0,
    greenDeckMode: u(5),
    blueDeckMode: u(6),
    commandsPending: u(7),
  };
}
