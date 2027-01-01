# dj-rro — Mix engine

Domain language of the mix engine: what the engine reads (a Mix), what it plays (Stems through Decks) and what it publishes (Engine Events). Judging inputs belongs to the Judge, outside the engine. It also covers the game around the engine: the player's Library, Performances, Playlists and Themes.

The code is still written in French. Where an identifier in the code differs from the English term, it is given after the term, as in **Fingerprint** — `Empreinte`.

## Language

### Mix and data

**Mix**:
Playable unit: metadata, three Stems, a bank of freestyle samples and one Chart per Difficulty.
_Avoid_: Song (that is the source audio), track, MixPackage

**Difficulty** — `Difficulty` (Rust), `difficulte` (TS):
Level of play of a Mix: Beginner, Easy, Medium, Hard, Expert (0 to 4); each Difficulty has its own Chart.
_Avoid_: Level

**Chart**:
Source file describing one Difficulty of a Mix (`.json`, or `.mid` to import).
_Avoid_: Score sheet, map

**Generated Chart**:
Chart generated from the Stems of a Mix: a first draft, meant to be played and then edited.
_Avoid_: auto-chart (for the Chart itself; that is the tool), AI Chart

**Fingerprint** — `Empreinte`:
Identity of a Mix, taken from the bytes of its files (Stems, Charts and samples, without the metadata): two Mixes with different Fingerprints are two distinct Mixes, even if they have the same title.
_Avoid_: Mix id, hash, folder name

**Chart Fingerprint** — `empreinteChart`:
Identity of what a Performance judges: the bytes of the three Stems and of the Chart of one Difficulty. Scores are attached to it, so editing the Easy Chart leaves the Expert scores alone.
_Avoid_: Performance Fingerprint, Fingerprint (alone, for this key)

**Timeline**:
Content of a Chart once loaded into the domain: Notes, Zones and Markers placed in time. The engine plays one Timeline at a time.
_Avoid_: Chart (for the loaded form)

**Chart Event**:
Any element of a Timeline: a Note, a Zone or a Marker.
_Avoid_: Event (alone)

**Note**:
Gesture expected from the player, instantaneous or held (tap, scratch, crossfade, spike, freestyle cue). The engine passes it on; the Judge judges it.
_Avoid_: Event

**Held Note** — `tenue`:
Tap or scratch Note that lasts: the gesture starts at its beginning and is held until its end.
_Avoid_: long note, sustain

**Zone**:
Interval of the Timeline, with a kind and a Lane, that changes the audio behaviour (Scratch Zone, FX Zone, Freestyle Crossfade Zone, Euphoria Phrase, Forced Center Zone).
_Avoid_: Region, section

**Marker**:
Instantaneous Chart Event with no expected gesture: start of a Section, tempo marker, effect kind, charter name.

**Section**:
Named interval of the Timeline, bounded by two consecutive Section Markers.

**Checkpoint**:
Start of a Section, seen as the target of a rewind.
_Avoid_: Save point

### Audio

**Lane**:
Colour that addresses Notes, Zones, buttons and Stems: Green, Blue or Red.
_Avoid_: Track, colour, side

**Stem**:
Audio of one Lane of a Mix, as long as the Mix.
_Avoid_: Track, channel

**Deck**:
Playhead of a Green or Blue Stem, with its own position, speed and mode (play, scratch, rewind). The Red Stem has no Deck.
_Avoid_: Deck A / Deck B, turntable (for the Deck), RedTrack

**Crossfader**:
Control that shares the gain between the Green Deck (−1) and the Blue Deck (+1); the Red Stem does not depend on it.
_Avoid_: Fader

**Override**:
Position forced on the Crossfader by a source other than the player (Rewind, Euphoria, forced centre); the highest-priority one wins, and the Crossfader goes back to the player when none is active any more.
_Avoid_: Forcing, auto-crossfade (for the mechanism)

**Scratch**:
Playback of a Deck driven by the speed of the turntable, only possible inside a Scratch Zone of its Lane, with the Lane's button held.

### Time

**Output Clock**:
Number of audio frames rendered by the output since it was opened; it only moves forward.
_Avoid_: Master clock (ambiguous), frame time

**Song Position**:
Current position on the Timeline, the one the player hears: derived from the Output Clock and corrected for the output latency; it moves with it while playing and jumps on a seek or a rewind.
_Avoid_: songTime, song time (ambiguous)

**Pre-roll** — `preroll_frames`:
Interval before the start of the Mix (negative Song Position) where the Stems are silent but the Timeline already runs.
_Avoid_: Count-in, lead-in

**Beat Grid**:
List of the beat positions of a Timeline, built from its tempo Markers; the reference for quantisation and synced effects.
_Avoid_: Tempo map, BPM grid

### Gameplay and boundary

**Judge**:
Module outside the engine that judges Notes, keeps the score and the gauges, and decides on a rewind or on Euphoria.
_Avoid_: Scorer, gameplay (for this role)

**Streak** — `serie`:
Number of Notes hit in a row; a Miss or a Stray brings it back to zero. Notes of the passage replayed after a Rewind do not lengthen it.
_Avoid_: Combo, chain

**Multiplier** — `multiplicateur`:
What multiplies the points of a hit Note: x1 to x4 from the Streak, doubled during Euphoria or the passage replayed after a Rewind.
_Avoid_: Bonus, level

**Multiplier Step** — `palier`:
Length of Streak that raises the Multiplier.
_Avoid_: Level, rung (that is one Note on the gauge)

**Euphoria**:
State in which the engine itself drives the Crossfader towards the Chart's target; turned on and off by the application.

**Euphoria Segment**:
Unit of the Euphoria gauge, earned by an Euphoria Phrase played without a Miss. Starting Euphoria spends all of them, and each one makes it last longer; a Segment earned meanwhile is for the next Euphoria.
_Avoid_: Charge (that is the **Rewind Charge**), bar

**Rewind**:
Return to the Checkpoint, asked for by the player with a gesture and granted by the Judge; the passage is then played again.
_Avoid_: Seek (it is free and is not judged), undo

**Rewind Charge**:
Right to one Rewind, earned by a streak of hit Notes; the player holds at most one, and the Rewind spends it.
_Avoid_: Segment (that is the Euphoria), token

**Input Device**:
Physical or logical controller (Wii turntable, Xbox 360 turntable, PS3 turntable, keyboard, MIDI) that produces Turntable States; the engine only knows these states. Only one Input Device is active at a time in a Performance, chosen in the Settings (`Reglages`); the keyboard always keeps the pause.
_Avoid_: Controller (for the port), gamepad (in general)

**Turntable Calibration** — `Calibration`, `CalibrationWii`, `CalibrationXbox`, `CalibrationPs3`:
Values specific to a type of Input Device (mounted side, Crossfader bounds, platter turns per unit, dead zone) used to normalise its Turntable States; measured by a guided screen and kept in the Settings. Not to be confused with the latency offsets, nor with the **Mapping**.
_Avoid_: Calibration (alone, ambiguous with latency)

**Mapping** — `Mapping`:
Which key or MIDI message triggers each action of the player, for an Input Device whose controls are not fixed: the keyboard, or a MIDI controller. A pad can stand in for a control the controller lacks: Crossfader left or right, scratch forward or backward, Rewind. The Mapping of a MIDI controller also holds the steps per turn and the direction of its jogs, learnt with it: a MIDI controller has no Turntable Calibration. The Wii, Xbox 360 and PS3 turntables have no Mapping.
_Avoid_: Bindings, key configuration, Calibration (for a MIDI controller)

**Shipped Mapping** — `MappingLivre`:
Mapping provided with the game for a MIDI controller that has been tested with it; the player can change it.
_Avoid_: Preset, profile, default Mapping (that of the keyboard)

**Jog**:
Rotating wheel of a MIDI controller, read as the platter. All the jogs of one controller drive the same Platter Speed, whichever side they are on.
_Avoid_: Deck (that is the playhead), turntable (for the wheel alone)

**Turntable State**:
Normalised state of an Input Device at one instant: Platter Speed, buttons, Crossfader position, effects dial.
_Avoid_: Raw input, HID report

**Platter Speed**:
Rotation speed of the turntable, in turns per second, signed (positive clockwise), already normalised by the Input Device whatever its resolution.
_Avoid_: Ticks, platter delta, raw speed

**Engine Event**:
Fact published by the engine to the application (Beat, Zone entry, rewind gesture…).
_Avoid_: Event (alone), callback

### Library and player

**Library** — `Bibliotheque`:
All the Mixes the player has: Mixes shipped with the game and Mixes they imported.
_Avoid_: Collection, catalogue

**Shipped Mix** — `MixLivre`:
Mix provided with the game under a free licence, described by the manifest in `content/`; its audio (Stems in Opus) is downloaded the first time it is chosen, then stays in the cache. Deleting it only empties the cache.
_Avoid_: Official Mix, base Mix, DLC

**Preview** — `Extrait`:
Twenty seconds of a Mix, its three Stems together, played in a loop in the menus while the cursor is on that Mix. It is not a Performance: no Judge, no Decks.
_Avoid_: Sample (reserved for freestyle samples), teaser

**Song** — `Morceau`:
Complete audio file provided by the player, before Separation; Import makes a Mix from it.
_Avoid_: Mix (for the source file), track

**Separation**:
Splitting a Song into three Stems, one per Lane.
_Avoid_: split, demixing

**Import** — `Import`, `importer`:
Any conversion of a source (Song, MIDI Chart) into a Mix in the native format, or the addition to the Library of a Mix already in that format. From a Song, it gives one Generated Chart per Difficulty, and the player checks the title, the artist and the tempo before the Mix joins the Library.
_Avoid_: Conversion, upload

**Performance** — `Partie`:
A Mix played at one Difficulty, from launch to the end screen; it carries a score and its Recording.
_Avoid_: Session, run, game

**Recording** — `Enregistrement`:
What is needed to replay a Performance and get its score back: the commands applied to the engine (Turntable States, Play, Pause, Seek, Euphoria, Rewind), timestamped in Output Clock by the worklet, the offsets and the output latency, and the Judge's ticks. It is kept with the score.
_Avoid_: Replay (there is no playback of it), input log

**Playlist**:
Ordered list of Mixes played as successive Performances at the same Difficulty, chosen at launch, with a total score.
_Avoid_: Set, setlist, megamix

**Playlist Run** — `PassagePlaylist`:
A Playlist played from start to end at one Difficulty: its Performances, all finished, and their total score. Quitting leaves no Playlist Run.
_Avoid_: Session, Playlist session

**Countdown** — `Decompte`:
The 3, 2, 1 shown before the first Note of each Performance of a Playlist, one figure per second. It is counted from the first Note, not from the start of the Mix: over a long intro, it shows while the music plays.
_Avoid_: Pre-roll (the silence before the Mix), count-in

**Recap** — `Recapitulatif`:
What a Playlist Run ends on: its total score and the score of each Mix, then one page per Performance with its judgements.
_Avoid_: End screen (that of a single Performance)

### Appearance

**Theme** — `Theme`:
Colour palette of the whole game; the only thing that changes its look.
_Avoid_: Skin, style

**Sharpness** — `nettete`:
How smooth the edges of the Highway are during a Performance. The player lets the game choose it (Auto) or forces it; it does not change the look.
_Avoid_: Quality (it also covers the effects a slow machine drops), antialiasing, resolution

**Signal** — `Signal`:
The three waves of the game, one per Lane, moved by the Stems: those of the Preview behind the menus, those of the Mix on the horizon of the Highway. It takes its colours from the Theme.
_Avoid_: Visualizer, spectrum

**Highway** — `Highway`:
What the player reads during a Performance: the three Wires, with the Notes and Zones that come from the horizon to the Hit Line.
_Avoid_: Track, board, runway

**Wire** — `Fil`:
Line of one Lane on the Highway, carrying its Notes. The Green and Blue Wires step outwards when the Chart expects the Crossfader on their side; the Red Wire stays straight.
_Avoid_: String (a data type), Stem wire, band

**Hit Line** — `ligne de frappe`:
Place on the Highway where a Note is at the Song Position: the moment to play it.
_Avoid_: Judgment line, strike line

## Relationships

- A **Mix** has three **Stems** (one per **Lane**) and one **Chart** per **Difficulty**; a **Chart** loads into a **Timeline**.
- A **Timeline** contains **Notes**, **Zones** and **Markers**; each **Section** starts with a **Checkpoint**.
- Two **Decks** (Green, Blue) read their **Stems**; the Red **Stem** follows the **Song Position** directly.
- The **Song Position** derives from the **Output Clock**; a **Deck** drifts from it during a **Scratch**, then jumps back to it on exit.
- The **Beat Grid** is built from the tempo **Markers** of the **Timeline**.
- The **Judge** reads the **Timeline** and the **Engine Events**; it drives the engine only through commands (rewind, Euphoria).
- An **Input Device** produces **Turntable States**; the engine takes the player's **Crossfader** position from them, which an **Override** can supersede.
- The **Import** of a **Song** goes through a **Separation**, then five **Generated Charts** (one per **Difficulty**), and adds a **Mix** to the **Library**.
- Regenerating the **Charts** of an imported **Mix** gives a new **Fingerprint**: the scores of the replaced **Charts** no longer show.
- A **Performance** plays a **Mix** at one **Difficulty**; its score is attached to the **Fingerprint** of the **Mix**, and its **Recording** lets it be replayed.
- A **Playlist** chains **Performances**, one per **Mix**, each starting by itself as soon as the previous one ends, with its **Countdown** and with no screen or audio transition between them; a **Playlist Run** groups them with their total score, and ends on a **Recap**.
- A **Shipped Mix** has the same **Fingerprint** in the manifest, in the Docker image and in the browser: that of its published Opus Stems.
- The **Signal** draws one wave per **Lane**, from the **Stem** of the same colour: in the **Preview** of the selected **Mix**, or in the **Mix** being played.
- When a **Performance** starts, the waves of the **Signal** become the **Wires** of the **Highway**, one per **Lane**; in a **Playlist**, the **Wires** are in place at once, behind the **Countdown**.
- The **Theme** colours the **Signal**, the **Highway** and their assets.

## Example dialogue

> **Dev:** "The player moves the turntable outside any Scratch Zone: does the Green Deck move?"
> **Expert:** "No. No Scratch outside a Zone: the engine publishes a movement Engine Event for the Judge, the audio does not change."
> **Dev:** "And a rewind, does the engine decide it?"
> **Expert:** "The engine detects the gesture and publishes it; the Judge checks the gauge and asks for the jump to the previous Checkpoint. The Song Position goes back, the Output Clock never does."

## Flagged ambiguities

- "master clock" meant both the count of rendered frames and the position in the song: split into **Output Clock** and **Song Position**.
- "green deck", "Deck A", "Green stem", "green lane" were synonyms: split into **Lane**, **Stem**, **Deck**.
- "note" covered gestures, intervals and cues: split into **Note**, **Zone**, **Marker**.
- "track", "song" and "Mix" were mixed up: the **Song** is the source audio, the **Mix** is what is played. **Song Position** is a position in the Mix, not in the Song.
- "skin" meant a set of replaceable 3D assets, given up in ADR 0022: only the **Theme** changes the look.
- "event" meant both the elements of the Chart and what the engine publishes: **Chart Event** versus **Engine Event**.
- "performance" in the sense of speed or cost is written "speed" or "cost": a **Performance** is always a played Mix.
