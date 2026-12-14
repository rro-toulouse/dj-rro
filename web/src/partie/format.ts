// Format des tableaux et tampons de rro_page.wasm (PRD M13, docs/web/page.md), en miroir de
// engine/rro-page/src/messages.rs et lib.rs : mêmes noms, mêmes valeurs (vérifié par
// tests/partie/format-page.test.ts).

// Tailles, en octets.
export const OCTETS_EVENT = 16;
export const OCTETS_NOTE = 32;
export const OCTETS_ZONE = 24;
export const OCTETS_MARKER = 24;
export const OCTETS_RESULTAT = 24;
export const OCTETS_COMMANDE = 8;
export const OCTETS_ETAT = 56;

// Capacités de la façade.
export const EVENT_CAPACITY = 1024;
export const RESULT_CAPACITY = 256;
export const COMMAND_CAPACITY = 16;

// `kind` des Notes.
export const NOTE_CROSSFADE = 1;
export const NOTE_TAP = 2;
export const NOTE_SCRATCH = 3;
export const NOTE_SPIKE = 4;
export const NOTE_FREESTYLE = 5;

// Lanes, comme dans les Engine Events.
export const LANE_GREEN = 0;
export const LANE_BLUE = 1;
export const LANE_RED = 2;

// Directions d'un scratch.
export const DIRECTION_UP = 0;
export const DIRECTION_DOWN = 1;
export const DIRECTION_ANY = 2;

// Cibles d'un crossfade, d'un spike ou d'un repère freestyle.
export const TARGET_GREEN = 0;
export const TARGET_CENTRE = 1;
export const TARGET_BLUE = 2;

// `kind` des Markers.
export const MARKER_TEMPO = 1;
export const MARKER_SECTION = 2;

// `kind` des jugements.
export const RESULT_PERFECT = 1;
export const RESULT_GOOD = 2;
export const RESULT_MISS = 3;
export const RESULT_STRAY = 4;
export const RESULT_HOLD_COMPLETE = 5;
export const RESULT_HOLD_BROKEN = 6;

// `euphoria_phrase` de l'état : l'Euphoria Phrase en cours.
export const PHRASE_HORS = 0;
export const PHRASE_EN_COURS = 1;
export const PHRASE_RATEE = 2;

// `kind` des commandes du Judge : ceux des commandes du moteur.
export { CMD_EUPHORIA, CMD_REWIND } from "../moteur/format";

// Slots de validation d'un Mix à l'import (PRD M16, ticket 2).
export const MIX_SLOT_MIX_JSON = 0;
/** MIX_SLOT_STEM + 3 × codec + Lane : le Stem de la Lane (0 à 2) dans le codec (0 : FLAC, 1 : Opus). */
export const MIX_SLOT_STEM = 2;
/** MIX_SLOT_CHART + d : le Chart de la Difficulté d (1 à 5). */
export const MIX_SLOT_CHART = 10;
/** MIX_SLOT_SAMPLE + n : le sample samples/NN.wav. */
export const MIX_SLOT_SAMPLE = 100;
