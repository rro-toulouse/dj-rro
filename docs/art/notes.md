# Visuals of the highway's Notes and Zones

Status: proposed on 2026-12-05, revised on 2026-12-22 (ADR 0022) and on 2026-12-23 (Notes of the chosen prototype) · References: `docs/engine.md` §7.2, PRD M8, PRD M9 (gesture readability), ADR 0011 (Blender → glTF pipeline), ADR 0022 (look of a Performance).

The revision describes the target: the game follows it ticket by ticket.

This document is the production spec for the highway's 3D assets: one sheet per Note or Zone type of `docs/engine.md` §7.2. Each sheet is written to be turned into a `tools/blender/assets/sm_*.py` script (ADR 0011).

**Art direction**: luminous lines on black, in the continuity of the menus (ADR 0022). The assets are dark solids outlined by glowing edges, with clean lines and 45° chamfers. They ride on Wires drawn by code; there is no floor. The style is **original**, in line with PRD M8: nothing in it is taken from an existing game's visual universe. The sheets describe what each visual must **tell the player** (the gesture, the Lane, the duration, the direction) and the shape chosen for this project.

## 1. Common rules

### 1.1 Frame of reference and dimensions

- 1 unit = 1 m. Dimensions are given in the frame of reference inherited from Unity, with `LaneSpacing = 1`:
  - X across: Green at −1, Red at 0, Blue at +1;
  - Y up;
  - Z in depth, from 0 on the hit line to +20 at the horizon.
- `build_asset.py` handles the conversion to Blender (Z up, 180° rotation about Z). When a sheet says "points towards +Z", this is the direction in that frame. Three.js reads a point (X, Y, Z) of it as (X, Y, −Z) (ADR 0011).
- **Pivot**: at the centre of the bounding box, as for the current assets, unless stated otherwise. The code scales the unit meshes (tails, plates) according to the duration.
- The highway is tilted and seen from afar, up to 20 m. No detail goes below **0.03 m**, and every silhouette must read at 20 m.

### 1.2 Materials

Exported materials are only placeholders. The game creates the Three.js materials from the Theme (ADR 0011, ADR 0013). Each mesh exposes these slots, in this order:

| Slot | Role | Rendering |
|---|---|---|
| `M_Body` | Volume of the solid | Almost black (≈ `#06080C`), low roughness, no emission |
| `M_Edge` | Glowing edges | Emissive, colour of the sheet's **Theme token** × `noteGlow`; this slot carries the bloom |
| `M_Core` | Bright core of a Note: bar of a puck, head of a scratch | Emissive, the token mixed with 75 % white, 1.5 times brighter than `M_Edge` |
| `M_Fill` | Fill of Zones and tails | Theme token, low emission (`zoneGlow`), slight transparency (alpha ≈ 0.35) |

The tokens are those of `Theme`: `Green`, `Red`, `Blue`, `Crossfade`, `Spike`, `Accent`, `Euphoria`, `Rewind`. A sheet never gives a hard-coded colour.

### 1.3 Glowing edges

- Edges are **modelled strips**, not a shader. They are faces of the `M_Edge` slot laid on the chamfers of the silhouette.
  - Width: 0.025 m, or 0.015 m on parts smaller than 0.3 m.
  - They are flush with the surface, raised slightly by 0.003 m to avoid z-fighting.
- Only **silhouette** edges light up: the outline seen from above and the top outline. Inner edges stay in `M_Body`, otherwise the bloom crushes the shape.
- **Notes** (N1 to N5) follow the chosen prototype instead: raised strips, 0.035 to 0.075 m wide and 0.04 to 0.05 m high (0.03 m on the upright pucks). The height matters as much as the width: far away, a strip lying across is only seen by its side.
- **Chamfers** at 45°, single segment. No rounding.

### 1.4 Budgets

| Part | Max. triangles |
|---|---|
| Note (puck, chevron) | 300 |
| Zone icon | 400 |
| Unit segment (tail, wire, stripe, plate) | 40 |
| Gate (Euphoria) | 600 |

### 1.5 Common states

These states come from the materials and from `HighwayFeedback`. They need no extra mesh.

- **Upcoming**: `M_Edge` at full intensity, `M_Body` opaque.
- **Hit**: the Note disappears in a burst of sparks; its Wire vibrates and a flash runs up it (drawn by code, ADR 0022).
- **Missed**: `M_Edge` drops to 20 % and turns grey; the Note keeps scrolling until it leaves.
- **Euphoria**: Notes keep the colour of their Lane. The Euphoria filter covers the whole image and leaves saturated colours alone (ADR 0022).
- **Rewind**: edges shift towards `Rewind`.

### 1.6 "High contrast" Theme

In this Theme, Lanes are also told apart by shape (`Theme.Shape`). Pucks therefore have three variants (sheet N1). The other sheets are already told apart by their shape, without relying on colour.

### 1.7 Context, outside the sheets

- The **Wires**, the **Hit Line** and its rings, the beat lines and the effects are drawn by code (ADR 0022). `SM_Lane`, `SM_HitLine`, `SM_WireSegment` and `SM_WireJoint` are removed.
- The Green and Blue Wires carry the crossfades and spikes (PRD M9 §2.1): sheets N5 and N14 give the path to draw.
- `SM_Crossfader` is the Crossfader marker: a white bar of 0.24 × 0.05 × 0.06 m. It slides on a faint rail drawn by code, 0.62 m in front of the Hit Line (Z = −0.62), from X = −1.6 to +1.6.

## 2. Sheets

Each sheet follows the same outline: **type numbers**, **gesture to convey**, **asset(s)**, **shape**, **dimensions**, **materials**, **variants**, **gap with what exists**.

---

### N1 — Tap (0, 1, 2)

- **Gesture**: press the Lane's button when the Note crosses the hit line. Hold if the Note has a tail.
- **Assets**: `SM_NoteTap`, `SM_TailStraight`, `SM_TailStop`, `SM_ChordLink`.
- **Shape of `SM_NoteTap`**: a flat **puck** lying on the Wire, an elongated octagon seen from above. Its dark body hides the Wire. A raised frame follows its outline, and a bright bar lies across the middle: it marks the instant to hit.
- **Dimensions**: 0.72 (X) × 0.11 (Y) × 0.56 (Z), corners cut by 0.065 × 0.14. Frame 0.035 wide, bar 0.50 × 0.06. Its foot is at Y = 0.
- **Materials**: `M_Body` for the volume, `M_Edge` for the frame, `M_Core` for the bar. Token: `Green`, `Red` or `Blue` depending on the Lane.
- **Variants**:
  - **High contrast**: Green keeps the puck. Red becomes `SM_NoteTapDiamond`, an upright diamond of 0.40 × 0.40 m. Blue becomes `SM_NoteTapTall`, an upright column of 0.30 × 0.45 m. Both are 0.25 m deep, with the same frame and bar on the face towards the player.
  - **Held tap**: the puck at the head, then `SM_TailStraight`, a unit ribbon 1 m long in Z, stretched by the code.
    - Cross-section of 0.22 (X) × 0.04 (Y).
    - Top in `M_Fill`, two longitudinal edges in `M_Edge`.
    - The ribbon ends with a stop: a small bar across, 0.30 × 0.04 × 0.04 m, in `M_Edge`. It is a separate asset, `SM_TailStop`, since the ribbon is stretched by the code (#227).
  - **Chord**: `SM_ChordLink` links the pucks of the same instant.
    - Unit bar 1 m long in X, with a 0.04 (Y) × 0.08 (Z) cross-section, placed at Y = 0.03, below the top of the pucks.
    - All in `M_Edge` with the `Accent` token, so that it stays visible far away.

---

### N2 — Scratch up (3, 4)

- **Gesture**: a turntable stroke **upwards** (away from the player), one-off, on the Green or Blue Lane.
- **Asset**: `SM_NoteScratch`, **three chevrons** in a row.
- **Shape**: strips lying on the Wire, pointing towards **+Z** (the horizon). The head is bright and 0.075 m wide. Two thinner chevrons (0.045 m) follow it, 0.42 m apart, to suggest momentum. There is no dark body.
- **Dimensions**: each chevron is 0.61 (X) × 0.64 (Z). The origin is on the head: it crosses the hit line on time. Placed flat, at Y = 0.045.
- **Materials**: `M_Core` for the head, `M_Edge` for the two others. Lane token.
- **Variants**:
  - **High contrast**: none, since the shape is already specific to the scratch.
  - **Held**: rare, but it exists. The chevrons then carry `SM_TailStraight` (N1).

---

### N3 — Scratch down (5, 6)

- **Gesture**: a turntable stroke **downwards** (towards the player), almost always one-off.
- **Asset**: `SM_NoteScratch` (N2), rotated 180° about Y by the code. The tips point towards **−Z**, towards the player.
- **Shape, dimensions, materials, variants**: identical to N2. It is the **same mesh**, so that the only readable difference is the direction.

---

### N4 — Scratch any direction / held scratch (7, 8)

- **Gesture**: scratch without stopping, both ways, for the whole duration of the Note (98 % of these Notes are held).
- **Assets**: `SM_ChevronDouble` at the head, `SM_TailZigzag` and `SM_TailJoint` for the tail.
- **Shape of the head**: two back-to-back chevrons, one towards +Z and the other towards −Z, that almost close into a **diamond** lying on the Wire. Strips 0.075 m wide, all in `M_Core`.
- **Dimensions of the head**: 0.61 (X) × 1.24 (Z). Placed flat, at Y = 0.045.
- **Shape of the tail**: `SM_TailZigzag` is a **unit segment** 1 m long in Z, which the code places and orients along the zigzag computed by `note-glyph.ts` (1.25 m between two tips, amplitude 0.2).
  - Cross-section of 0.06 × 0.04, all in `M_Edge`.
  - A **joint** `SM_TailJoint` (octagonal prism, 0.065 m in diameter and 0.04 m high, in `M_Edge`) closes each tip of the zigzag.
- **Materials**: Lane token.
- **Variants**: a one-off Note (the remaining 2 %) has no tail.

---

### N5 — Crossfade right-Blue / centre / left-Green (9, 10, 11)

- **Gesture**: move the Crossfader to the target position (Blue on the right, centre, Green on the left) when the Note passes. A direct move from one side to the other is possible.
- **Asset**: `SM_Chevron`, a **double chevron** lying flat. The Wire is drawn by code (ADR 0022).
- **Shape of the Wire**: a continuous line that moves outwards, or back, in one short step at the time of the Note.
- **Shape of the chevrons**: two strips 0.06 m wide, each 0.22 (X) × 0.72 (Z), 0.26 m apart. They point left or right, in the direction of the gesture.
- **Placement**: at Y = 0.045, in the middle of the step of the Wire that moves.
- **Materials**: the Wire takes the token of its Lane, `Green` or `Blue`. The chevrons are all in `M_Edge`, `Crossfade` token.
- **Variants**:
  - **Crossfade to centre (10)**: the moved-out Wire returns to its place, and the chevrons on it point inwards.
  - **Direct move**: a single double chevron, on the Wire of the target Lane.
  - **Crossfade to centre while the Crossfader is already expected there** (the first Note of every Generated Chart): nothing is drawn, since no Wire moves and there is no gesture. The Judge still judges it; a hit has no effect on the Highway, a Miss keeps its own.

---

### N6 — Effects Zone Green / Blue / Red (12, 13, 14)

- **Gesture**: turn the effects knob for the whole Zone. The effect type (Filter, BeatRoll…, `docs/engine.md` §5) **is not shown**.
- **Drawn by code** (`web/src/scene/gestes-de-zone.ts`), with no plate and no icon. Only the entry and exit bars are an asset, `SM_ZoneGate`: 0.80 × 0.04 × 0.04 m, in `M_Edge`.
- **Shape of the Zone**: two thin rails, 0.80 m apart, like those of an Euphoria phrase.
- **Shape of the gesture**: a half dial lying on the highway, 0.60 m in radius, with nine ticks. It arrives with the entry of the Zone, then stays on the Hit Line until the exit.
- **Behaviour**: on the Hit Line, a white needle points at the real effect parameter (`effects_param` in the snapshot, `docs/engine.md` §5.1): 0 on the left, 0.5 towards the horizon, 1 on the right. The arc is lit from 0 to the needle.
- **Materials**: Lane token.
- **Variants**:
  - **Red (14)**: the same Zone on the Red Lane. It exists in no Wii Chart, but must be displayed.

---

### N7 — Euphoria phrase (15)

- **Gesture**: the phrase's Notes ask for no gesture of their own, but hitting all of them recharges Euphoria. The player must see where the phrase **starts and ends**.
- **Assets**: `SM_EuphoriaRail`, `SM_EuphoriaGate`, `SM_EuphoriaGateLow`.
- **Shape**:
  - `SM_EuphoriaRail` is a unit rail 1 m long in Z, with a 0.05 (X) × 0.08 (Y) cross-section, placed on **each outer edge** of the highway, at X = ±1.7, so as to stay clear of the moved-out wires (±1.6). It is all in `M_Edge`, with a 0.01 m chamfer.
  - `SM_EuphoriaGate` is a **gate** across the highway, placed at the entry of the phrase.
    - It is shaped as a half-octagon 3.6 m wide and 0.9 m high, with a 0.05 × 0.05 cross-section.
    - It is all in `M_Edge`, except an inner trim in `M_Body` that sets it apart from the background.
    - A low version, 3.6 × 0.25 m, closes the phrase. It is a separate asset, `SM_EuphoriaGateLow`, so that scaling the gate does not distort its cross-section (#231).
- **Materials**: `Euphoria` token. The phrase's Notes keep the colour of their Lane.
- **Variants**: when the phrase is failed (a missed Note), the rail and the end gate switch to the "Missed" state (§1.5).
- **Gap with what exists**:
  - M9 left the Euphoria phrase "unchanged", that is, a generic plate. These two assets are new.
  - The failed phrase is displayed (#364). The Judge gives the state of the current Euphoria Phrase (`EtatJuge.euphoriaPhrase`, #232). From `PHRASE_RATEE` on, the highway holds on to the phrase by its Zone index: its rails and its low end gate switch to the "Missed" state (§1.5), with the material and Theme of missed Notes. It stays so until it leaves the highway, even when the Judge goes back to `PHRASE_HORS`. Its entry gate, already passed, and the phrases further on stay normal.

---

### N8 — Sample / freestyle scratch (16)

- **Gesture**: press the Lane's button as often as you like, each press plays the sample (`docs/engine.md` §6). The sample number is **not shown**.
- **Drawn by code**, like N6: two rails and the entry and exit bars.
- **Shape of the gesture**: a round button lying on the Wire, 0.42 m in radius: a ring around a bright cap. Rings spread from it while it arrives, except with `prefers-reduced-motion`. It then stays on the Hit Line until the exit.
- **Behaviour**: while the player holds the Lane's button, the cap sinks and lights up.
- **Materials**: token of the sample's Lane, given by the sample Zone.
- **Variants**: none, since sample Zones never overlap.

---

### N9 — Freestyle crossfade Zone (17)

- **Gesture**: mix freely with the Crossfader for the whole Zone. A dashed line shows the ideal position; following it is optional.
- **Drawn by code** (`web/src/scene/ligne-ideale.ts`), with no plate and no icon. Only the entry and exit bars are an asset, `SM_ZoneGate`, widened to the rails.
- **Shape of the Zone**: two thin rails, 0.25 m outside the stops of the Crossfader (X = ±1.85), like those of an Euphoria phrase. During the Zone they come down to the rail of the Crossfader marker.
- **Ideal line**: strokes 0.26 m long, spaced 0.16 m apart, at the abscissa of the Crossfader marker: keeping the marker on the line is following it.
  - It starts at the expected Crossfader and steps across at each N16 cue.
  - At the end of a held cue, it goes back to the expected Crossfader. A cue that is not held keeps its side until the next one.
- **Materials**: `Crossfade` token.
- **Variants**: during the Zone, the Green and Blue Wires turn **dotted**: 0.3 m strokes spaced 0.2 m apart, to say "free".

---

### N10 — Scratch Zone Green / Blue (20, 21)

- **Gesture**: hold the Lane's button and move the platter. The Zone announces the scratches it contains; taps are allowed.
- **Drawn by code**, like N6: two rails and the entry and exit bars.
- **Shape of the gesture**: a record seen from above, 0.62 m in radius, with three grooves, a central button and a white mark. It arrives with the entry of the Zone, then stays on the Hit Line, over the rings, until the exit.
- **Behaviour**: the mark turns with the Deck, as the platter does: 0.4 turn per second at normal speed (`docs/engine.md` §3.3), clockwise when it plays forwards. The central button lights up while the Lane's button is held.
- **Materials**: Lane token.
- **Variants**: none. The chevrons of the scratches pass over the record.

---

### N11 — Effects on all Lanes (22)

- **Gesture**: turn the effects knob, which acts on all Lanes at once.
- **Shape**: as N6, but a **single** Zone covers the whole highway. Its rails stand at the ends of the Hit Line, and its dial spans the Hit Line from one end to the other. `SM_ZoneGate` is widened likewise.
- **Materials**: `Accent` token, so that no single Lane seems to be the one concerned.
- **Variants**: none.

---

### N12 — Crossfader forced to centre (23)

- **Gesture**: none. The engine holds the Crossfader in the centre for the whole Zone (`docs/engine.md` §3.2). At the exit the player's own position applies again, so it is better to have it back in the centre.
- **Drawn by code** (`web/src/scene/etau.ts`), with no plate, no icon and no bars.
- **Shape**: a **clamp**. Two rails at X = ±0.36, 0.02 m wide, run from the entry to the exit. A small hook, 0.15 m outwards and 0.15 m past the Zone, marks each end. They never cross the Green and Blue Wires.
- **Glow**: the player has nothing to do, so the clamp stays behind the Notes: 30 % of a Note's glow for the rails, 60 % for the hooks. Only the jaws are bright (110 %).
- **Behaviour**: during the Zone, two jaws hold the Crossfader marker on its rail.
- **Materials**: `Crossfade` token.
- **Variants**: the Wires stay straight during the Zone (PRD M9 §2.1).

---

### N13 — Battle: player change / checkpoints (26)

**No visual on the highway.** It is a hook of the Battle mode (`ChunkRemix.xml`), out of v1 scope. If it is ever displayed, it will be through the HUD and not through a highway asset.

---

### N14 — Crossfade spike Green / Blue / centre (27, 28, 29)

- **Gesture**: a quick **back-and-forth** of the Crossfader to the target position, in 1/32 to 1/16 of a bar, then back to the starting position.
- **Drawn by code**, with no asset and no chevron: the peak of the Wires announces the spike alone.
- **Shape**: a **triangular spike**. The Wire leaves its place at a slant, then comes back at a slant, with no plateau. Green and Blue both make it when both have to move.
- **Materials**: `Spike` token on the two slants. They keep their full glow on a Wire dimmed by the Crossfader.
- **Variants**:
  - **Centre spike (29)**: it always starts from one side. The spike forms an **inward notch**.
  - **High contrast**: the slant (no plateau) is enough to tell a spike from a crossfade, without colour.

---

### N15 — Megamix transition (30)

**No visual of its own.** It is a hook of the mix sequencing. The mandatory centred crossfade it imposes is already shown by the crossfade Notes (N5) and by the forced-centre Zone (N12), when the Chart contains them.

---

### N16 — Freestyle crossfade markers Green / Blue (31, 32)

- **Gesture**: a **suggested** moment to switch towards Green or Blue, during an N9 Zone. The Judge does not judge it (`docs/engine.md` §10.2).
- **Drawn by code**, with the ideal line of N9.
- **Shape**: the double chevron of a crossfade (N5), lying flat, in **dashes**: the same gesture, but optional. It lies in the middle of the step of the ideal line and points the way it goes. The end of a held cue has one too, pointing back.
- **Behaviour**: its two chevrons light up one after the other, in the direction of the gesture, except with `prefers-reduced-motion`.
- **Materials**: `Crossfade` token.
- **Variants**: a cue that asks for the side the line is already on lies on the line. A cue outside any N9 Zone, which the format allows, has its chevron and no line.

---

### N17 — Unknown (34)

**No visual.** The meaning is unknown (Euphoria disabled?) and the type only appears in 2 Wii mixes (🔬). The sheet will be written once the type is understood.

## 3. Asset summary

| Asset | Sheets | Status |
|---|---|---|
| `SM_NoteTap` (+ `Diamond`, `Tall`) | N1 | Done, shape of the prototype |
| `SM_TailStraight`, `SM_TailStop` | N1, N2 | Done (#227) |
| `SM_ChordLink` | N1 | Done (#227) |
| `SM_NoteScratch` | N2, N3 | Done, shape of the prototype |
| `SM_ChevronDouble` | N4 | Done, shape of the prototype |
| `SM_TailZigzag`, `SM_TailJoint` | N4 | Done (#227) |
| `SM_WireSegment`, `SM_WireJoint`, `SM_Lane`, `SM_HitLine` | none | Replaced by code (ADR 0022) |
| `SM_Booth`, `SM_Turntable` | none | Removed from the game (ADR 0022) |
| `SM_Chevron` | N5 | Done, shape of the prototype |
| `SM_ZoneGate` | N6, N8, N9, N10, N11 | New |
| `SM_ZoneStripe`, `SM_IconDial`, `SM_IconPad`, `SM_IconFader`, `SM_IconCentre`, `SM_ZonePlate`, `SM_ChevronOutline`, `SM_ChevronSpike` | none | Replaced by code (ADR 0022) |
| `SM_EuphoriaRail`, `SM_EuphoriaGate` | N7 | New |

Reworking these assets will be done in separate tickets: one ticket per family (Notes, Zones, icons, Euphoria). Each ticket will produce validation captures labelled `manuel`, as in M8.
