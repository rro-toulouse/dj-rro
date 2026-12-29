# Menus: "the Signal", with an audio Preview

The menus were plain HTML forms over the game scene. Five neon directions were prototyped as clickable pages (branch `proto/menus-neon`, never merged): A the Booth, B the Record crate, C the Highway, D the Neon street, E the Signal. **E was chosen**: three waves, one per Lane, are the only decoration, and giant type does the rest.

**Look**:
- The waves are drawn by a full-screen shader (`web/src/signal/scene-signal.ts`), in the Lane colours of the Theme, with the WebGL renderer the game already has. The scene of the Highway is not rendered outside a Performance.
- Text and controls stay DOM (ADR 0013), in Svelte, with one shared stylesheet (`web/src/jeu/ui/signal.css`). No UI library.
- One font, Big Shoulders Display (OFL-1.1), bundled through `@fontsource`, so nothing is fetched from another origin.
- The waves time their own drawing (`web/src/signal/cadence.ts`). When it takes more than 50 ms, as it does without a graphics card, they pause for four times as long: a decoration must not slow an Import down. The CI showed it, with menus up to fifty times slower.
- The end screen draws the real rise of the score with the same three lines.
- With `prefers-reduced-motion`, the waves are calm.
- The HUD of a Performance is out of scope.

**Preview** (`Extrait`):
- The Mix under the cursor plays 20 s in a loop, starting a third of the way in, after 350 ms on it. Each Stem goes through its own analyser, and that analyser moves the wave of its Lane.
- An Opus Stem is cut on its Ogg pages, so only the passage is decoded and not the whole song. The three Stems are aligned on the **end** of the passage, the only bound that decoders treat alike. Oracle: `web/e2e/signal.e2e.ts` compares the passage with the same frames of the fully decoded Stem. A FLAC Stem is decoded whole.
- It has its own `AudioContext`, suspended outside the menus: the engine and its audio thread do not know about it.
- A Shipped Mix that is not in the cache is downloaded after 400 ms on it, then plays. The Mix selected when the game opens is not downloaded until the player acts.

**Title screen**: browsers only allow sound after a gesture. "Press a key or click" gives that gesture before the Library. A gamepad button does not count as one for the browser, so the first press has to be on the keyboard or the mouse. Back from the latency calibration page (`/?reglages`) skips it and reopens the Settings: they need no sound, and the first key or click there gives the gesture.

**Navigation**: the same gestures from the turntable and the keyboard, in every screen. The platter scrolls, the Crossfader changes the Difficulty (or the focused field), Green confirms, Red goes back, Blue opens the actions. They move the focus of the DOM, so the mouse, Tab and screen readers keep working.

**Settings**: five words (Sound, Image, Controls, Language, Save; Image added on 2026-12-23 for the Sharpness, ADR 0022) and only the section of the current word, where eight words used to index one long scroll. Browsing the words shows each section without a press; Green enters it, Red goes back to its word, then leaves the Settings. Controls shows what applies now: the Turntable Calibration of the active Input Device only, and the keyboard keys folded. The storage warning is in Save, which always stays in the menu. The version is a muted line at the bottom.

**Rejected alternatives**:
- **Concepts A to D**: the author picked E after trying the five prototypes.
- **Publishing separate preview files**: imported Mixes would have none, and the Shipped Mixes would need a second set of audio on R2.
- **Playing the Preview through the engine**: it loads a whole Mix, and would tie the menus to the audio thread.

Source: grill on the menus and choice of the prototype (2026-12-21).

**Amendment of 2026-12-22 (ADR 0022)**: the HUD and the look of a Performance are decided there. The Signal no longer stops at the menus: its waves become the Wires when a Performance starts, and stay on the horizon.

**Amendment of 2026-12-29 (grill on the Controls section)**: Controls becomes a list of Input Devices, each with its own page. It used to stack one block per kind of turntable, each with its own logic, and a MIDI controller would have added a sixth.
- **List, then page.** One line per Input Device, the keyboard included, with its name and its state. Green opens the page, Red goes back to the list, then to the word. Every page has the same rows in the same order, and leaves out those its device does not have: state, "Always use this device", connection, Turntable Calibration, Mapping.
- **Five states**: active, ready (connected, but another one drives the game), off (known, but not answering), to connect (never set up), unavailable (the browser cannot read it). An error is shown on the page, under the state.
- **Every supported kind is always listed**, even one never connected. The Wii and PS3 turntables used to vanish without a word in a browser without WebHID; they now say that they need Chrome or Edge.
- **Automatic stays the default**: a connected turntable wins over the keyboard. "Always use this device" replaces the device menu; unticked, the choice is automatic again.
- **Any connected turntable can be calibrated**, not only the active one. This replaces "the Turntable Calibration of the active Input Device only" above.
- **A single Xbox 360 turntable**: its page asks which controller it is, with one answer. Several controllers could be declared, but they shared one Turntable Calibration.
- **Connecting a Wii or PS3 turntable takes the mouse or the keyboard**: the browser only opens its picker after a real click or key, never after a turntable button. The page says so.
- **MIDI later**: one line per controller, under its own name, because each has its own Mapping. The list therefore accepts several devices of one kind. Nothing about MIDI is shown until it works.

Rejected: everything on one screen in folding blocks (as long as before), a connection wizard (it hides the state of the devices), and making the last device touched the active one (a turntable that drifts at rest would take over).
