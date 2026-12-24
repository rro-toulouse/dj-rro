# Performance: the waves of the Signal become the Wires

The menus are "the Signal" (ADR 0021): three waves on black, one per Lane. A Performance still showed the M8 scene: a purple grid, a booth, a 3D turntable and a plain HUD. The two looked like two games. Five directions were prototyped as standalone pages (branch `proto/partie`, never merged): A the Strings, B the Braid, C the Groove, D the Signal, E the Black Water. **A was chosen**: when a Performance starts, the waves stretch towards the horizon and become the three Wires the player plays.

**Look**:
- **Wires**: one luminous line per Lane, Red included. A hit makes its Wire vibrate and sends a flash up it. The Green and Blue Wires still step outwards for the expected Crossfader. The Wire of the Stem the Crossfader cuts is dimmed.
- **Hit Line**: a white line and the three rings of the logo on each Wire. The Crossfader marker is a small white bar on its own rail, in front of the Hit Line: on the line, it hid the ring and the Note at the moment to play it (amended on 2026-12-23).
- **Signal**: its waves stay on the horizon during the Performance.
- **Beats**: faint lines across the Highway come towards the player.
- **Start**: the waves align during the 2 s of the Pre-roll, without delaying the Mix, and early enough to read the first Note. There is no alignment on a restart, nor in a Playlist, whose Countdown is read in front of the Highway.
- **HUD**: in scope, in the type of the menus. The Euphoria gauge shows the Judge's three segments, then drains with the beats left while Euphoria is on (amended on 2026-12-23), and the Rewind Charge is a record that turns white when it is earned, then steps backwards on each beat; a reminder shows under the judgement for 3 s when a streak breaks with a charge ready (amended on 2026-12-23). On the right of the Multiplier, a gauge fills up from the bottom, one rung per hit Note; full, it empties and the Multiplier goes up with a short bounce. It stays full at the highest Multiplier, is dimmed during the passage replayed after a Rewind, and drains in red when the Streak breaks. The next Multiplier is not shown: a first version filled it up under the current one, which took more room and gave a second number to read (amended twice on 2026-12-24).

**Euphoria**: a light filter in the `Euphoria` colour of the Theme.
- It opens as a ring from the Hit Line in under a second, and closes back to it.
- It tints blacks and greys and leaves saturated colours alone, so that the Lanes and the Crossfader chevrons stay readable.
- Three strands coil around each Wire, and a glow breathes on the horizon.
- The colour becomes violet in the Neon Theme and soft violet in Sober. High contrast keeps yellow. The rails and gates of the Euphoria Phrases use the same colour.

**Who draws what**: the Wires, the Hit Line, its rings and the effects are drawn by code. Notes, the entry and exit bars of the Zones, and Euphoria gates stay `.glb` assets (ADR 0011), painted from the Theme. The Zones are drawn by code: the dial, the button and the record follow what the player does, and the ideal line of a Freestyle Crossfade Zone follows its cues, which a fixed mesh cannot; the clamp of a Forced Center Zone holds the marker. A spike has no chevron: the peak of the Wires announces it alone (amended on 2026-12-23). The Notes take the shapes of the prototype A: flat pucks with a bright bar, chevrons lying on the Wires (`docs/art/notes.md`).

**The booth and the 3D turntable are removed**, and nothing replaces them.

**Skins are given up**: of the five Skin Parts, the set and the turntables are gone and the Highway is drawn by code. No Skin was ever selectable in the game. The Theme alone changes the look.

**What moves the Wires and the Signal**: the envelope of each Stem, computed by the page when the Mix loads, then read at the position of its Deck (at the Song Position for Red). A Scratch therefore moves its Wire, and a frozen instant always gives the same image. The audio effects do not show.

**Slow machines**: when frames take too long, the game drops, in this order: Sharpness from High to Medium, the afterglow, the bloom to half then a quarter of its resolution, Sharpness from Medium to Low, then the waves on the horizon (amended on 2026-12-23: Sharpness was added). When Sharpness is forced, it never drops, but the effects still do. The shape, colour and position of the Notes, the Wires and the Hit Line never change. The measure is the duration of the frames, not the time of the graphics card, which goes up when an idle card slows down. An interval of 1 s or more is a hidden tab and does not count; without a graphics card, a real frame can last over 250 ms. The 20 ms threshold has not been checked on a modest machine. The player can force the Sharpness in the Settings (Image: Auto, High, Medium, Low), for the next Performance, and it is part of the save export; Auto, the default, follows this scale. A forced level that is too heavy is left as it is: the Settings say to choose Auto. The effects have no setting (amended on 2026-12-23). The target stays that of `docs/web/images-de-reference.md`.

**Going back up** (amended on 2026-12-23): after a finished Performance with no slow measurement, the game goes back up one step, never during a Performance. If the step just regained is lost again during the next Performance, it stops going up until the page reloads, so that the image does not oscillate. A Performance that is still too slow at the bottom of the scale has nothing left to drop, but does not go up either. With a forced Sharpness, only the effects come back. The step reached is kept from one visit to the next in `localStorage`, outside the save export (ADR 0017); an unreadable value starts from the top. The demonstration and the `nettete` URL setting neither read nor write it.

**`prefers-reduced-motion`**: no shockwave, glitch, chromatic aberration, camera roll or animated alignment. Vibration and particles are reduced, and the Euphoria filter fades in. The gauge of the Multiplier keeps its fill and its colours, without the bounces nor the emptying animation (amended on 2026-12-24). The hit flashes stay: they inform the player.

**Rejected alternatives**:
- **B the Braid**: ribbons of filaments that untangle in front of the player. Distant Notes read later.
- **C the Groove**: the bands curl into a record. The Notes of the inner Lane are too small.
- **D the Signal**: a horizontal scroll. It changes the reading direction of the game.
- **E the Black Water**: beams falling into water. It loses the depth of the Highway.
- **Everything in `.glb`**: a line that vibrates and aligns itself does not suit a mesh.
- **Everything in code**: it would throw away the Note, Zone and icon assets, which already cover the spikes, the effects Zones and the freestyle.
- **Levels published by the engine**: exact, but they change the snapshot and add work on the audio thread for a decoration.
- **A line shooting to the horizon on each beat during Euphoria**: tried in the prototype and refused by the author.

Source: grill on the look of a Performance and choice of the prototype (2026-12-22).
