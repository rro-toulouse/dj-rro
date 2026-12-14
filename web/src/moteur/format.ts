// Format des messages échangés avec le moteur (PRD M12, docs/web/files-moteur.md), en miroir de
// engine/rro-web/src/messages.rs et lib.rs : mêmes noms, mêmes valeurs (vérifié par
// tests/format.test.ts).

// Tailles, en mots de 4 octets.
/** Commande : 32 octets. */
export const MOTS_COMMANDE = 8;
/** Engine Event : 16 octets. */
export const MOTS_EVENT = 4;
/** Snapshot : 14 f64 puis 8 u32, 144 octets. */
export const MOTS_SNAPSHOT = 36;
/** Taille d'un bloc de l'AudioWorklet (render quantum), en frames. */
export const BLOC_WORKLET = 128;

// Capacités de la façade.
export const INBOX_CAPACITY = 256;
export const PENDING_CAPACITY = 256;
export const EVENT_CAPACITY = 1024;
/** Entrées du journal des commandes appliquées, par bloc, dans la façade. */
export const JOURNAL_CAPACITY = 256;
/** Capacité de la file du journal dans le SAB : de quoi tenir sans lecteur pendant plus d'un
 * bloc plein, ou des secondes de jeu ordinaire. Côté TS seulement. */
export const JOURNAL_FILE_CAPACITY = 4096;
export const MAX_BLOCK_FRAMES = 1024;

// Slots des fichiers d'un Mix.
export const SLOT_MIX_JSON = 0;
export const SLOT_CHART = 1;
export const SLOT_GREEN = 2;
export const SLOT_BLUE = 3;
export const SLOT_RED = 4;
/** Un script.json des golden, pour rro_script_parse (tests du navigateur). */
export const SLOT_SCRIPT = 5;
/** SLOT_SAMPLE + n : le sample samples/NN.wav. */
export const SLOT_SAMPLE = 100;

// `kind` des commandes.
export const CMD_PLAY = 1;
export const CMD_PAUSE = 2;
export const CMD_SEEK = 3;
export const CMD_INPUT = 4;
export const CMD_OVERRIDE = 5;
export const CMD_EUPHORIA = 6;
export const CMD_REWIND = 7;
export const CMD_OFFSETS = 8;
export const CMD_OUTPUT_LATENCY = 9;

// Sources d'Override.
export const OVERRIDE_REWIND = 1;
export const OVERRIDE_EUPHORIA = 2;
export const OVERRIDE_CENTRE = 3;

// `kind` des Engine Events.
export const EVT_BEAT = 1;
export const EVT_SECTION_START = 2;
export const EVT_ZONE_ENTER = 3;
export const EVT_ZONE_EXIT = 4;
export const EVT_MIX_ENDED = 5;
export const EVT_REWIND_GESTURE = 6;
export const EVT_EUPHORIA_BUTTON = 7;
export const EVT_REWIND_DONE = 8;
export const EVT_SAMPLE_TRIGGERED = 9;
export const EVT_BUTTON_DOWN = 10;
export const EVT_BUTTON_UP = 11;
export const EVT_CROSSFADER_ZONE = 12;
export const EVT_SCRATCH_MOTION = 13;

// États du transport.
export const STATE_STOPPED = 0;
export const STATE_PLAYING = 1;
export const STATE_PAUSED = 2;
export const STATE_ENDED = 3;
