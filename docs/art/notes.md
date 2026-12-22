# Visuals of the highway's Notes and Zones

Status: proposed on 2026-12-05, revised on 2026-12-22 (ADR 0022) · References: `docs/engine.md` §7.2, PRD M8, PRD M9 (gesture readability), ADR 0011 (Blender → glTF pipeline), ADR 0022 (look of a Performance).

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
| `M_Fill` | Fill of Zones and tails | Theme token, low emission (`zoneGlow`), slight transparency (alpha ≈ 0.35) |

The tokens are those of `Theme`: `Green`, `Red`, `Blue`, `Crossfade`, `Spike`, `Accent`, `Euphoria`, `Rewind`. A sheet never gives a hard-coded colour.

### 1.3 Glowing edges

- Edges are **modelled strips**, not a shader. They are faces of the `M_Edge` slot laid on the chamfers of the silhouette.
  - Width: 0.025 m, or 0.015 m on parts smaller than 0.3 m.
  - They are flush with the surface, raised slightly by 0.003 m to avoid z-fighting.
- Only **silhouette** edges light up: the outline seen from above and the top outline. Inner edges stay in `M_Body`, otherwise the bloom crushes the shape.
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

- The **Wires**, the **Hit Line** and its rings, the beat lines and the effects are drawn by code (ADR 0022). `SM_Lane`, `SM_HitLine`, `SM_WireSegment` and `SM_WireJoint` are no longer used.
- The Green and Blue Wires carry the crossfades and spikes (PRD M9 §2.1): sheets N5 and N14 give the path to draw.
- `SM_Crossfader` stays as the Crossfader marker.

## 2. Sheets

Each sheet follows the same outline: **type numbers**, **gesture to convey**, **asset(s)**, **shape**, **dimensions**, **materials**, **variants**, **gap with what exists**.

---

### N1 — Tap (0, 1, 2)

- **Gesture**: press the Lane's button when the Note crosses the hit line. Hold if the Note has a tail.
- **Assets**: `SM_NoteTap`, `SM_TailStraight`, `SM_ChordLink`.
- **Shape of `SM_NoteTap`**: a low, wide **puck**.
  - Seen from above, an elongated octagon: a 0.70 × 0.25 m rectangle with its four corners chamfered by 0.06 m.
  - The sides are vertical and the top flat.
  - On the top, a groove across (X), 0.03 m wide and 0.01 m deep, in the middle. This is the "key".
- **Dimensions**: 0.70 (X) × 0.20 (Y) × 0.25 (Z). Placed at Y = 0.10, centred on the Lane.
- **Materials**:
  - `M_Body` for the volume.
  - `M_Edge` on the top outline of the octagon, the bottom outline and the bottom of the groove.
  - Token: `Green`, `Red` or `Blue` depending on the Lane.
- **Variants**:
  - **High contrast**: Green keeps the puck. Red becomes `SM_NoteTapDiamond`, a diamond seen from the front, 0.32 × 0.32 m, rotated 45° about Z, 0.25 m deep. Blue becomes `SM_NoteTapTall`, a 0.30 × 0.45 × 0.25 m column with chamfered corners. Both variants follow the same edge rules.
  - **Held tap**: the puck at the head, then `SM_TailStraight`, a unit ribbon 1 m long in Z, stretched by the code.
    - Cross-section of 0.12 (X) × 0.03 (Y).
    - Top in `M_Fill`, two longitudinal edges in `M_Edge`.
    - The ribbon ends with a stop: a small bar across, 0.20 × 0.04 × 0.04 m, in `M_Edge`, at the end of the Note. It is a separate asset, `SM_TailStop`, since the ribbon is stretched by the code (#227).
  - **Chord**: `SM_ChordLink` links the pucks of the same instant.
    - Unit bar 1 m long in X, with a 0.04 (Y) × 0.08 (Z) cross-section, placed at Y = 0.05, below the level of the pucks.
    - The two long edges are in `M_Edge` with the `Accent` token.
- **Gap with what exists**:
  - `SM_Note` is a bevelled block without dedicated edges. It needs the groove and the `M_Body` and `M_Edge` slots.
  - The variants, the tail stop and the chord link are drawn today with scaled cubes. They become assets.

---

### N2 — Scratch up (3, 4)

- **Gesture**: a turntable stroke **upwards** (away from the player), one-off, on the Green or Blue Lane.
- **Asset**: `SM_NoteScratch`, an **arrowhead chevron**.
- **Shape**:
  - A solid chevron seen from above, inscribed in a 0.75 m square, pointing towards **+Z** (the horizon). Its arms are 0.18 m wide and the rear notch is 0.25 m deep.
  - Thickness of 0.15 m.
  - A second glowing edge, parallel to the front edge, is set back by 0.10 m. It doubles the front edge to suggest momentum.
- **Dimensions**: 0.75 (X) × 0.15 (Y) × 0.75 (Z). Placed at Y = 0.15, tilted by −35° about X (`ScratchTilt`) to face the camera.
- **Materials**:
  - `M_Body` for the volume.
  - `M_Edge` on the whole top outline and on the set-back line.
  - Lane token.
- **Variants**:
  - **High contrast**: none, since the shape is already specific to the scratch.
  - **Held**: rare, but it exists. The chevron then carries `SM_TailStraight` (N1).
- **Gap with what exists**:
  - `SM_NoteScratch` is today a hexagonal prism. It is replaced by this chevron, which takes the outline of `SM_Chevron` and becomes the single asset for directional scratches.
  - The M9 code (`GlyphShape.ChevronForward`) does not change.

---

### N3 — Scratch down (5, 6)

- **Gesture**: a turntable stroke **downwards** (towards the player), almost always one-off.
- **Asset**: `SM_NoteScratch` (N2), rotated 180° about Y by the code. The tip points towards **−Z**, towards the player.
- **Shape, dimensions, materials**: identical to N2. It is the **same mesh**, so that the only readable difference is the direction.
- **Variants**: identical to N2.
- **Gap with what exists**: the same as N2.

---

### N4 — Scratch any direction / held scratch (7, 8)

- **Gesture**: scratch without stopping, both ways, for the whole duration of the Note (98 % of these Notes are held).
- **Assets**: `SM_ChevronDouble` at the head, `SM_TailZigzag` for the tail.
- **Shape of the head**:
  - Two back-to-back chevrons, one towards +Z and the other towards −Z, inscribed in a 0.75 m square.
  - The arms are 0.14 m wide, and a 0.06 m gap separates the two chevrons.
  - Thickness of 0.15 m.
- **Dimensions of the head**: 0.75 × 0.15 × 0.75. Same placement as N2 (Y = 0.15, tilted by −35°).
- **Shape of the tail**: `SM_TailZigzag` is a ribbon **unit segment** 1 m long in Z, which the code places and orients along the zigzag computed by `NoteGlyph.Zigzag` (period 0.5, amplitude 0.2).
  - Cross-section of 0.10 × 0.03.
  - Top in `M_Fill`, longitudinal edges in `M_Edge`.
  - A **joint** `SM_TailJoint` (octagonal prism, 0.10 m in diameter and 0.04 m high, in `M_Edge`) hides each tip of the zigzag.
- **Materials**: Lane token.
- **Variants**: a one-off Note (the remaining 2 %) has no tail.
- **Gap with what exists**:
  - `SM_ChevronDouble` already exists. It needs the `M_Body` and `M_Edge` slots and the central gap.
  - The zigzag is made today of generic strokes. The joint is to be created.

---

### N5 — Crossfade right-Blue / centre / left-Green (9, 10, 11)

- **Gesture**: move the Crossfader to the target position (Blue on the right, centre, Green on the left) when the Note passes. A direct move from one side to the other is possible.
- **Asset**: `SM_Chevron` standing upright for the direction of the gesture. The Wire is drawn by code (ADR 0022).
- **Shape of the Wire**: a continuous line that moves outwards, or back, in one short step at the time of the Note.
- **Shape of the chevron**:
  - The current outline of `SM_Chevron` (1 m square, thickness 0.2), scaled to 0.70 m by the code (`ChevronSize`).
  - It stands **upright**, tilted by 70° (`ChevronTilt`), and points left or right in the direction of the gesture.
  - It is placed at Y = 0.35, at the start of the step, on the wire that moves.
- **Materials**:
  - Wire: token of its Lane, `Green` or `Blue`.
  - Chevron: `Crossfade` token. `M_Body` for the solid part, `M_Edge` on the front and back outline.
- **Variants**:
  - **Crossfade to centre (10)**: the moved-out wire returns to its place, and the chevron points inwards.
  - **Direct move**: two chevrons at the same Z, one on each wire, in opposite directions. One comes in, the other goes out.
- **Gap with what exists**:
  - The Wire is drawn today with `SM_WireSegment` and `SM_WireJoint`, which the code replaces.
  - `SM_Chevron` must get the `M_Body` and `M_Edge` slots.

---

### N6 — Effects Zone Green / Blue / Red (12, 13, 14)

- **Gesture**: turn the effects knob for the whole Zone. The effect type (Filter, BeatRoll…, `docs/engine.md` §5) **is not shown**.
- **Assets**: `SM_ZonePlate`, `SM_ZoneGate`, `SM_IconDial`.
- **Shape of the plate**: `SM_ZonePlate` is a unit plate 1 m long in Z, 0.80 (X) × 0.02 (Y), placed at Y = −0.02 on the Lane.
  - Top in `M_Fill`.
  - Two side rails in `M_Edge`, 0.03 × 0.03, along the whole length.
- **Shape of the entry**: `SM_ZoneGate` is a bar across, 0.80 × 0.04 × 0.04 m, in `M_Edge`, placed on the plate at the start of the Zone, with an identical bar at the end. These bars clearly mark the start and the end.
- **Shape of the icon**: `SM_IconDial` stands facing the player, inscribed in a 1 m square and scaled to 0.60 m by the code (`IconSize`). It is tilted back by 20° and placed above the entry.
  - A solid disc 0.72 m in diameter and 0.08 m thick, 16-sided, in `M_Body`.
  - A ring open over 270°, 0.06 m wide, in `M_Edge` around the rim, opening at the bottom.
  - A raised 0.07 × 0.30 m needle, from the centre towards "2 o'clock", in `M_Edge`.
  - Three 0.05 × 0.10 m ticks at −60°, 0° and +60°, in `M_Edge`.
- **Materials**: Lane token for the plate, the entry and the icon's edges.
- **Variants**:
  - **Red (14)**: the same Zone on the Red Lane. It exists in no Wii Chart, but must be displayed.
- **Gap with what exists**:
  - The plate is today a scaled `SM_Lane`, with no rails and no entry.
  - `SM_IconDial` exists, but with a 24-sided disc and no ring or slots.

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

- **Gesture**: hold the Lane's button to scratch the sample, release to let it play, press again to restart it. The sample number is **not shown**.
- **Assets**: `SM_ZonePlate` and `SM_ZoneGate` (N6), `SM_IconPad`.
- **Shape of the icon**: `SM_IconPad` stands facing the player, with the same placement and scale as `SM_IconDial`.
  - A 0.90 m square frame, made of 0.10 m bars, in `M_Body`, with the outer and inner outlines in `M_Edge`.
  - A 0.45 m square button in the centre, raised by 0.12 m. Its front face is in `M_Fill`, its edges in `M_Edge`.
  - A small wave above the button, made of three zigzag segments 0.03 m wide, in `M_Edge`. It tells "sample" apart from "tap".
- **Materials**: token of the sample's Lane, given by the sample Zone.
- **Variants**: none, since sample Zones never overlap.
- **Gap with what exists**: `SM_IconPad` exists with no wave or slots, and the plate is the same as N6.

---

### N9 — Freestyle crossfade Zone (17)

- **Gesture**: mix freely with the Crossfader for the whole Zone. The N16 markers suggest moments to switch.
- **Assets**: `SM_ZonePlate` (N6) on the Red Lane, `SM_IconFader`.
- **Shape of the icon**: `SM_IconFader` has the same placement and scale as the other icons.
  - A horizontal 0.80 × 0.10 m slot in `M_Body`, with an outline in `M_Edge`.
  - Three 0.04 × 0.12 m notches, in `M_Edge`, on the left, in the centre and on the right.
  - A 0.16 × 0.30 × 0.12 m slider on the central notch, with its edges in `M_Edge`.
- **Materials**: `Crossfade` token.
- **Variants**: during the Zone, the Green and Blue Wires turn **dotted**: 0.3 m strokes spaced 0.2 m apart, to say "free".
- **Gap with what exists**:
  - Nothing exists yet: the `freestyle-crossfade` type is in the Chart, but it is not drawn.
  - The dots need a change in `HighwayLayout`.

---

### N10 — Scratch Zone Green / Blue (20, 21)

- **Gesture**: a zone where the player scratches, with taps allowed. It announces the scratches it contains.
- **Assets**: `SM_ZonePlate` and `SM_ZoneGate` (N6), `SM_ZoneStripe`.
- **Shape of the stripes**: `SM_ZoneStripe` is a flat parallelogram 0.08 m wide (`StripeWidth`), 0.60 m long along the diagonal, at 45° to the right, and 0.012 m thick.
  - It is all in `M_Edge`, with no chamfer.
  - The stripes are placed every 0.6 m (`ZoneGlyph.StripePeriod`), 0.3 m from the edges.
- **Materials**: Lane token. The plate is at `M_Fill`, the stripes at `StripeGlow`.
- **Variants**: no icon. The stripes are enough, and the chevrons of the scratches laid on them give the detail.
- **Gap with what exists**: the stripes are today scaled cubes, and the entry is missing.

---

### N11 — Effects on all Lanes (22)

- **Gesture**: turn the effects knob, which acts on all Lanes at once.
- **Assets**: `SM_ZonePlate` (N6) scaled to 2.80 m wide (the three Lanes), `SM_ZoneGate` widened likewise, `SM_IconDial` (N6) centred on the Red Lane.
- **Shape**: as N6, but a **single** plate covers the whole highway. The side rails stay on the outer edges.
- **Materials**: `Accent` token, so that no single Lane seems to be the one concerned.
- **Variants**: none.
- **Gap with what exists**: to be checked in `HighwayView`. If the case is not drawn separately, it is to be added.

---

### N12 — Crossfader forced to centre (23)

- **Gesture**: keep the Crossfader **in the centre** for the whole Zone.
- **Assets**: `SM_ZonePlate` (N6) on the Red Lane, `SM_IconCentre`.
- **Shape of the icon**: `SM_IconCentre` has the same placement and scale as the other icons.
  - A central vertical 0.08 × 0.70 m bar in `M_Edge`.
  - Two small 0.30 m chevrons, one on each side, that **point towards the bar** ("> | <"). They are in `M_Body`, with their edges in `M_Edge`.
- **Materials**: `Crossfade` token.
- **Variants**: the Wires stay straight during the Zone (PRD M9 §2.1). The code handles this, with no extra asset.
- **Gap with what exists**: the icon is new. Today, the Zone is only a plate.

---

### N13 — Battle: player change / checkpoints (26)

**No visual on the highway.** It is a hook of the Battle mode (`ChunkRemix.xml`), out of v1 scope. If it is ever displayed, it will be through the HUD and not through a highway asset.

---

### N14 — Crossfade spike Green / Blue / centre (27, 28, 29)

- **Gesture**: a quick **back-and-forth** of the Crossfader to the target position, in 1/32 to 1/16 of a bar, then back to the starting position.
- **Asset**: `SM_ChevronSpike`.
- **Shape of the wire**: a **triangular spike**. The wire leaves its place at a slant, then comes back at a slant, with no plateau. The code draws it, with a bright point at the tip.
- **Shape of the chevron**: `SM_ChevronSpike` has the outline of `SM_Chevron`, plus, behind the tip, a **return hook**.
  - The hook is a small 0.25 m arm, folded back at 135°, that says "and come back".
  - Same placement and size as N5.
- **Materials**: `Spike` token, for the chevron and for the tip. The wire keeps the colour of its Lane.
- **Variants**:
  - **Centre spike (29)**: it always starts from one side. The spike forms an **inward notch** and the chevron points towards the centre.
  - **High contrast**: the slanted spike (no plateau) and the return hook are enough to tell a spike from a crossfade, without colour.
- **Gap with what exists**: today, a spike uses an `SM_Chevron` coloured `Spike`. The hook is new.

---

### N15 — Megamix transition (30)

**No visual of its own.** It is a hook of the mix sequencing. The mandatory centred crossfade it imposes is already shown by the crossfade Notes (N5) and by the forced-centre Zone (N12), when the Chart contains them.

---

### N16 — Freestyle crossfade markers Green / Blue (31, 32)

- **Gesture**: a **suggested** moment to switch towards Green or Blue, during an N9 Zone. Timing is scored, but the marker is not mandatory.
- **Assets**: `SM_ChevronOutline`, and `SM_TailStraight` (N1) if the marker is held.
- **Shape**: the outline of `SM_Chevron`, **hollowed out**.
  - Only a frame remains, 0.06 m wide and 0.10 m thick, all in `M_Edge`, with no `M_Body`.
  - The empty inside says "optional".
  - Same placement and size as N5: upright, pointing towards the target Lane.
- **Materials**: token of the target Lane, `Green` or `Blue`.
- **Variants**: when the marker is **held**, a straight tail in `M_Fill` starts from the marker and follows the target wire to the end.
- **Gap with what exists**: nothing exists yet. The `freestyle` Note is in the Chart, but it is not drawn.

---

### N17 — Unknown (34)

**No visual.** The meaning is unknown (Euphoria disabled?) and the type only appears in 2 Wii mixes (🔬). The sheet will be written once the type is understood.

## 3. Asset summary

| Asset | Sheets | Status |
|---|---|---|
| `SM_NoteTap` (+ `Diamond`, `Tall`) | N1 | Done (#227), replaces `SM_Note` |
| `SM_TailStraight`, `SM_TailStop` | N1, N2, N16 | Done (#227) |
| `SM_ChordLink` | N1 | Done (#227) |
| `SM_NoteScratch` | N2, N3 | Done (#227) |
| `SM_ChevronDouble` | N4 | Done (#227) |
| `SM_TailZigzag`, `SM_TailJoint` | N4 | Done (#227) |
| `SM_WireSegment`, `SM_WireJoint`, `SM_Lane`, `SM_HitLine` | none | Replaced by code (ADR 0022) |
| `SM_Booth`, `SM_Turntable` | none | Removed from the game (ADR 0022) |
| `SM_Chevron` | N5 | To rework (slots) |
| `SM_ChevronSpike` | N14 | New |
| `SM_ChevronOutline` | N16 | New |
| `SM_ZonePlate`, `SM_ZoneGate` | N6, N8, N9, N10, N11, N12 | New |
| `SM_ZoneStripe` | N10 | New |
| `SM_IconDial` | N6, N11 | To rework |
| `SM_IconPad` | N8 | To rework |
| `SM_IconFader`, `SM_IconCentre` | N9, N12 | New |
| `SM_EuphoriaRail`, `SM_EuphoriaGate` | N7 | New |

Reworking these assets will be done in separate tickets: one ticket per family (Notes, Zones, icons, Euphoria). Each ticket will produce validation captures labelled `manuel`, as in M8.
