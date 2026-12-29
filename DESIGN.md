---
name: dj-rro
description: Three luminous lines on black, one per Lane, and giant condensed white type.
colors:
  background: "#050509"
  text: "#e9e6f2"
  text-strong: "#ffffff"
  text-muted: "#8f88a8"
  rule: "#3a3550"
  lane-green: "#7ced95"
  lane-red: "#f37c7c"
  lane-blue: "#89b3f9"
  crossfade: "#f9f395"
  spike: "#ffcb59"
  accent: "#e189ff"
  euphoria: "#ad6fff"
  rewind: "#ffa0cb"
  alert: "#ffcc66"
  danger: "#ff7b7b"
  logo-green: "#3dff8f"
  logo-red: "#ff5263"
  logo-blue: "#45a8ff"
  logo-disc: "#25203a"
  logo-ink: "#14111f"
typography:
  display:
    fontFamily: Big Shoulders Display
    fontWeight: 800
    lineHeight: 0.88
  title:
    fontFamily: Big Shoulders Display
    fontWeight: 800
    lineHeight: 1.05
  body:
    fontFamily: Big Shoulders Display
    fontWeight: 500
    lineHeight: 1.3
rounded:
  none: 0px
  full: 9999px
---

# Design of dj-rro

The visual identity of dj-rro, for anyone making something **around** the game: a showcase site, a slide deck, a poster, a video.

- **Part 1** describes what the game uses today. The code is the source: if a value here differs from the code, the code is right.
- **Part 2** adapts it to a site and to slides. Those are recommendations, not decisions already taken in the project.

Related documents: [ADR 0021](docs/adr/0021-menus-signal.md) (menus), [ADR 0022](docs/adr/0022-partie-wires.md) (look of a Performance), [docs/art/notes.md](docs/art/notes.md) (3D assets), [CONTEXT.md](CONTEXT.md) (vocabulary).

## The idea in one picture

A Mix is made of three Stems. Each has a colour and becomes **one line of light**. In the menus the three lines are waves moved by the music. When a Performance starts, they stretch towards the horizon and become the three Wires the player plays. At the end, they draw the rise of the score.

Everything follows from that:

1. **Three lines, always the same three.** Green, red, blue. They are the only decoration.
2. **Black does the rest.** No panels, cards, gradients or background images.
3. **Type is the layout.** The word that matters is giant and white; everything else steps back.
4. **Colour carries meaning.** It never decorates.

![The Highway: three Wires, the Hit Line and the Signal on the horizon](web/e2e/__images__/rendu-reference.e2e.ts/taps-accord-tenue-linux.png)

---

# Part 1: what the game uses

## Colours

### Interface

Source: [signal.css](web/src/jeu/ui/signal.css). The contrast is measured against the background.

| Token | CSS variable | Hex | Contrast | Use |
|---|---|---|---|---|
| Background | `--fond` | `#050509` | – | Page background and text glow |
| Strong text | – | `#ffffff` | 20.3 | Titles, numbers, the selected item, focus |
| Text | `--texte` | `#e9e6f2` | 16.5 | Running text, commands |
| Muted text | `--retrait` | `#8f88a8` | 6.1 | Unselected items, labels, a missed judgement |
| Rule | `--filet` | `#3a3550` | 1.7 | Underlines of fields, empty gauges. Never text |
| Alert | `--alerte` | `#ffcc66` | 13.6 | Warnings |
| Danger | `--danger` | `#ff7b7b` | 8.1 | Errors, destructive settings |

Overlays use the background colour: 90 % opaque for a panel, 82 % for the pause. The Performance itself is drawn on pure black.

### Lanes

| Lane | Hex | Side | Carries |
|---|---|---|---|
| Green | `#7ced95` | Left | A Stem read by the Green Deck: the vocals, for an imported Song |
| Red | `#f37c7c` | Centre | The Stem that is always audible: drums and bass, for an imported Song |
| Blue | `#89b3f9` | Right | A Stem read by the Blue Deck: the other instruments, for an imported Song |

From left to right the order is **green, red, blue**, on the Highway as in the logo. The menu waves are not ordered: they cross.

In the menus, a dot in a Lane colour shows which turntable button triggers a command: green confirms, red goes back, blue opens the actions.

### Gameplay

| Token | Neon hex | Means |
|---|---|---|
| Crossfade | `#f9f395` | Everything about the Crossfader: moves, Freestyle Crossfade Zones, Forced Center Zones |
| Spike | `#ffcb59` | Move the Crossfader there and back: the peak of the Wire |
| Accent | `#e189ff` | Several Lanes at once: chord link, FX Zone on all Lanes |
| Euphoria | `#ad6fff` | Euphoria Phrases, the Euphoria filter, the gauge and multiplier while it is on |
| Rewind | `#ffa0cb` | Tint of the image during a Rewind |

### Themes

Source: [theme.ts](web/src/highway/theme.ts). A Theme changes the Lane and gameplay colours together. The game has three, and **Neon is the default and the public face of the project**. There is no selector in the Settings yet: a Theme is chosen in the URL.

| Token | Neon (`neon`) | High contrast (`high-contrast`) | Sober (`sober`) |
|---|---|---|---|
| Green | `#7ced95` | `#00ceb3` | `#add4b8` |
| Red | `#f37c7c` | `#f37c00` | `#e2adad` |
| Blue | `#89b3f9` | `#a0daf3` | `#adc0e5` |
| Crossfade | `#f9f395` | `#f9f389` | `#e7e5cb` |
| Spike | `#ffcb59` | `#e7cbda` | `#e7d3bc` |
| Accent | `#e189ff` | `#f3f3f3` | `#bcbcce` |
| Euphoria | `#ad6fff` | `#f9f389` | `#cbbced` |
| Rewind | `#ffa0cb` | `#e7cbda` | `#e1c4d3` |
| Bloom | 1.6 | 1.2 | 0.6 |

High contrast is based on the Okabe-Ito palette for colour-blind players. It also gives each Lane its own Note shape: a flat puck (green), a diamond (red), a tall block (blue).

> `theme.ts` stores colours as **linear** components from 0 to 1. Do not multiply them by 255: the hex values above are already converted to sRGB.

## Typography

One typeface: **Big Shoulders Display**, condensed, in two weights. It is under the SIL Open Font License 1.1 and bundled by the npm package `@fontsource/big-shoulders-display`, so the game loads no font from another site. The fallback is `"Arial Narrow", sans-serif`.

- **800** for titles, numbers and the selected item.
- **500** for everything else.
- Numbers that change use `font-variant-numeric: tabular-nums`.
- Sentence case everywhere: "Mix complete", "Best streak". No capitals for style, no italics, no letter-spacing.

Sizes follow the **height** of the screen, so that the game looks the same from 16:9 to 32:9:

| Element | Size | At 1080p | Weight | Line height |
|---|---|---|---|---|
| Final score | 36vh | 389 px | 800 | 0.9 |
| Mix title | 11 to 27vh, by length | 119 to 292 px | 800 | 0.88 |
| Pause words | 17vh | 184 px | 800 | 1.05 |
| Multiplier | 15vh | 162 px | 800 | 1 |
| Score in play | 10vh | 108 px | 800 | 0.95 |
| Settings words | 9.4vh | 102 px | 800 | 1.05 |
| Judgement | 7vh | 76 px | 800 | 1 |
| Screen heading | 5vh | 54 px | 500 | 1 |
| Body | 2.8vh, from 17 to 36 px | 30 px | 500 | 1.3 |

A very long word shrinks the Mix title further, so that it fits: see [titre-geant.ts](web/src/jeu/ui/titre-geant.ts).

## Logo

The three lines draw every letter. The **d** is a record with its groove and its centre, seen from above; the last **o** closes the word as a full record. The same three rings mark each Wire on the Hit Line.

Files in [docs/art/logo/](docs/art/logo/), with a preview page (`index.html`):

| File | Use |
|---|---|
| `logo-dj-rro.svg` | Colour wordmark |
| `logo-dj-rro-light.svg` | White wordmark, for dark backgrounds. The one on the title screen |
| `logo-dj-rro-dark.svg` | Dark wordmark (`#14111f`), for light backgrounds and print |
| `logo-d.svg`, `logo-d-light.svg`, `logo-d-dark.svg` | The d alone, for square spaces |
| `favicon.svg` | Colour d with thicker lines, readable at 16 px |

The game's own favicon is [web/public/favicon.svg](web/public/favicon.svg): the d in one colour, white or dark according to the browser's colour scheme.

- The colour logo has its own, more saturated colours: `#3dff8f`, `#ff5263`, `#45a8ff`, on a `#25203a` disc. Keep them inside the logo. Everything around it uses the Lane colours.
- The name is written **dj-rro** in text: lower case, with the hyphen, even at the start of a sentence.
- The wordmark is about 2.3 times as wide as it is high.

## Layout

- **Side margin**: `max(4vw, 50vw - 105vh)`. On an ultrawide screen, the content stays in the middle.
- **Left-aligned**, starting from the top left. The secondary list is on the right, the commands on one line at the bottom.
- **Lots of black.** A screen has one giant element, one list at most, and one line of commands.
- Text laid over the waves gets a glow in the background colour, to stay readable: `text-shadow: 0 0 8px #050509, 0 0 8px #050509`.

| Screen | Giant element | Waves |
|---|---|---|
| Title | The white logo and "Press a key or click" | Wide, across the middle |
| Library | Title of the selected Mix | Under the title, moved by its Preview |
| Settings | The five section words | Flat, at the very bottom |
| Performance | The Highway | On the horizon |
| Pause | Resume, Restart, Quit | The frozen Performance, dimmed |
| End | The score | They draw the rise of the score |

## Components

There are no boxes. State is shown by **white** and by **an underline**.

| Component | Look |
|---|---|
| Button, link | Bare text. Hover: white. Focus: white, with a 3 px white underline |
| Command | The same, after a dot of 0.62em in the colour of its turntable button |
| Selected item in a list | White, weight 800, underlined; its neighbours fade with distance |
| Difficulty | Name, best score below in 800. Selected: white with a 4 px underline. Others: muted |
| Text field | Transparent, 3 px underline in the rule colour, white on focus |
| Slider, progress bar | Flat bar, white on the rule colour |
| Euphoria gauge | Three flat segments, white. While Euphoria is on, they take its colour and drain from right to left with the beats left; a thin white line under a segment marks one earned for the next Euphoria |
| Rewind Charge | A 4.4vh record before the word: in the rule colour when empty, white with its word when earned |
| Rewind reminder | A 3.6vh white record and "Rewind", under the judgement, for 3 s after a streak breaks with a Rewind Charge ready |
| Message | Background colour at 92 %, 4 px white bar on the left; in the danger colour for an error |

**Shapes**: right angles only. Circles are reserved for dots, charges and records. No rounded corners, no drop shadows, no icons in the interface.

## The Signal

The three waves behind the menus, drawn by a full-screen shader ([scene-signal.ts](web/src/signal/scene-signal.ts)).

- Each line is the real sound of its Stem. With no sound, it undulates slowly.
- The stroke is thin and constant, about 5 px at 1080p, brighter than its colour, with a soft halo.
- Lines cross freely, and their light adds up.

## The Highway

What the player sees during a Performance, drawn with Three.js.

- **Camera**: fixed, slightly above and behind the Hit Line, tilted down by 20°, 52° of vertical field of view. Notes take 2 s from the horizon to the Hit Line.
- **Wires**: one luminous line per Lane. A hit makes its Wire vibrate and sends a flash up it. The Green or Blue Wire steps outwards when the Crossfader is expected on its side, and dims when the Crossfader cuts it.
- **Hit Line**: a white line, with the three rings of the logo on each Wire, in the Lane colour lightened with white.
- **Crossfader marker**: a small white bar sliding on its own faint rail, in front of the Hit Line.
- **Notes**: glTF assets modelled in Blender. Pucks are nearly black solids (about `#06080c`) with a raised glowing frame and a bright bar that marks the instant to hit. Chevrons are bare strips of light lying flat on the Wires.
- **Zones**: drawn by code, between two thin rails. Only their entry and exit bars are assets, like the gates and rails of the Euphoria Phrases. There are 16 assets in all, painted from the Theme.

Shape tells the gesture, colour tells the Lane.

| Note | Gesture |
|---|---|
| Flat puck with a bright bar | Press the Lane's button |
| Puck with a straight tail | Press and hold |
| Pucks linked by a bar in the accent colour | Press together |
| Three chevrons in a row along the Wire, the first one bright | Scratch, away from or towards the player |
| Bright diamond with a zigzag tail | Scratch both ways, without stopping |
| Yellow double chevron, on a sideways step of the Wire | Move the Crossfader that way |
| Orange peak of the Wire, with no chevron | Move the Crossfader there and back |

A Zone shows the control to use. Its drawing arrives with the Zone, stays on the Hit Line until the end, and most of them **follow what the player does**:

| Zone | Drawing | Follows |
|---|---|---|
| FX Zone | Half dial with ticks, on one Lane or across the whole Hit Line | A white needle points at the value of the effects dial |
| Sample Zone | Round button, with rings spreading from it as it arrives | The cap sinks and lights up while the button is held |
| Scratch Zone | Record seen from above, with its grooves | A white mark turns with the Deck; the centre lights up while the button is held |
| Freestyle Crossfade Zone | Dashed yellow line and dashed double chevrons, between wide rails; the Green and Blue Wires turn dotted | Nothing: the line suggests where to keep the Crossfader marker |
| Forced Center Zone | A clamp: two thin, dim yellow rails around the centre, with a small hook at each end | Two jaws hold the Crossfader marker |
| Euphoria Phrase | Violet gate and rails | The rails and the end gate go grey when a Note is missed |

So a **dashed** line always means "free" or "optional", and inside a Zone **white** marks what the player controls.

![A Scratch Zone: the record on the Hit Line, and a held scratch](web/e2e/__images__/rendu-reference.e2e.ts/zone-scratch-linux.png)

![An FX Zone on all Lanes: the dial and its needle](web/e2e/__images__/rendu-reference.e2e.ts/zones-effets-sample-linux.png)

**Euphoria** covers the image with a light violet filter that opens as a ring from the Hit Line. It tints blacks and greys and leaves the Lane colours alone. Three strands coil around each Wire.

![A Performance in Euphoria](web/e2e/__images__/rendu-reference.e2e.ts/euphorie-linux.png)

**Light**: bloom on the luminous lines only, neutral tone mapping that keeps the hues, and a short afterglow on the Wires and waves. If the machine is slow, the edges go from High to Medium Sharpness first, then the afterglow goes, then the bloom resolution, then the last edge smoothing, then the waves.

## Motion

Movement comes from the music or from the player. Nothing moves to attract attention, with one exception: the record of a Rewind Charge, which is easy to forget. It turns backwards, like the gesture, and on the beats of the Mix. With `prefers-reduced-motion`, it stays still.

| Movement | Duration |
|---|---|
| List scrolling | 0.16 s, ease-out |
| Mix title appearing, rising by 3vh | 0.2 s, `cubic-bezier(0.2, 0.9, 0.2, 1)` |
| Beat pulse | 0.15 s |
| Rewind Charge earned: two turns backwards | 1.4 s, `cubic-bezier(0.1, 0.7, 0.2, 1)` |
| Rewind Charge ready: an eighth of a turn backwards on each beat | 0.4 s, `cubic-bezier(0.1, 0.8, 0.2, 1)` |
| Rewind reminder: fade in and out | 0.25 s |
| Effects of a hit | 0.8 s |
| Glitch of a missed Note | 0.3 s |
| Menu waves becoming the Wires | 1.2 s |
| Euphoria filter | opens in 0.75 s, closes in 0.55 s |

With `prefers-reduced-motion`, the waves calm down, and the shockwaves, the glitch, the animated alignment, the rings of the sample button and the sweep of the suggested chevrons disappear. The hit flashes stay, because they inform the player.

## Words

- Short and direct, addressed to the player: "Press a key or click", "Import a Song".
- The only exclamation mark in the interface is "Euphoria!", while it is on.
- The game speaks English and French. **Euphoria**, **Rewind**, **Perfect**, **Good**, **Miss** and the names of the Difficulties are the same in both.
- Project terms take a capital and follow [CONTEXT.md](CONTEXT.md): Mix, Stem, Lane, Deck, Crossfader, Performance.

## Technology

| Part | Built with |
|---|---|
| Audio engine and Judge | Rust, compiled to WebAssembly |
| Sound output | AudioWorklet, on its own thread, fed through lock-free queues |
| 3D scene | Three.js (WebGL), with bloom |
| Interface | Svelte and TypeScript, one shared stylesheet, no UI library |
| 3D assets | Blender, scripted in Python, exported to glTF |
| Splitting a Song into Stems | Spleeter in ONNX Runtime Web, on WebGPU or the processor |
| Controllers | Keyboard, Xbox 360 turntable (Gamepad API), Wii and PS3 turntables (WebHID) |
| Build and tests | Vite, Vitest, Playwright, cargo-nextest |
| Hosting | Static files only: nothing is computed on a server |

---

# Part 2: outside the game

## Starter stylesheet

```css
:root {
  --background: #050509;
  --text: #e9e6f2;
  --strong: #ffffff;
  --muted: #8f88a8;
  --rule: #3a3550;
  --green: #7ced95;
  --red: #f37c7c;
  --blue: #89b3f9;
  --euphoria: #ad6fff;
  --margin: max(4vw, 50vw - 105vh);
}
body {
  margin: 0;
  background: var(--background);
  color: var(--text);
  font: 500 clamp(20px, 2.8vh, 36px) / 1.3 "Big Shoulders Display", "Arial Narrow", sans-serif;
}
h1, h2 {
  margin: 0;
  color: var(--strong);
  font-weight: 800;
  line-height: 0.95;
  text-wrap: balance;
}
h1 { font-size: clamp(56px, 14vw, 27vh); }
h2 { font-size: clamp(40px, 8vw, 12vh); }
a {
  color: var(--strong);
  text-decoration: none;
  border-bottom: 3px solid var(--rule);
}
a:is(:hover, :focus-visible) {
  outline: 0;
  border-color: var(--strong);
}
```

With a bundler, import `@fontsource/big-shoulders-display/latin-500` and `latin-800`, plus `latin-ext-500` and `latin-ext-800` for accents outside Western European languages.

## Still waves

For a slide, a poster, or a page where the shader is too much. Save it as an SVG file, or paste it into the page.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 480" fill="none" stroke-width="5">
  <defs>
    <filter id="halo" filterUnits="userSpaceOnUse" x="0" y="0" width="1920" height="480">
      <feGaussianBlur stdDeviation="22" />
    </filter>
    <g id="waves">
      <path stroke="#7ced95" d="M-40 190C200 120 420 60 700 100S1160 230 1400 220S1760 300 1960 310" />
      <path stroke="#f37c7c" d="M-40 320C180 340 300 210 520 220S960 340 1180 330S1560 200 1960 250" />
      <path stroke="#89b3f9" d="M-40 150C200 170 300 400 540 390S900 240 1100 220S1500 60 1960 280" />
    </g>
  </defs>
  <use href="#waves" stroke-width="16" filter="url(#halo)" opacity="0.7" />
  <use href="#waves" />
</svg>
```

Use one set of waves per page or slide, across the full width, touching both edges.

## Showcase site

One page, dark only. A possible order:

1. **Opening**: the white wordmark, one sentence, "Play" linking to <https://dj-rro.party>. The waves run across the screen.
2. **A Performance**: a full-width video or capture of the Highway, with no frame around it.
3. **How it plays**: three giant words, one per section: Scratch, Crossfade, Euphoria. Each has one sentence and one close-up: the record of a Scratch Zone, the yellow double chevron, the violet filter.
4. **Your music**: importing a Song splits it into three Stems, in the browser. The three lines separate here.
5. **Controllers**: keyboard, Xbox 360 turntable, Wii turntable, PS3 turntable.
6. **Open source**: Rust, WebAssembly, no server; links to the repo and the licences.
7. **Footer**: credits of the Mixes, licences.

Points to watch:

- Say near "Play" that the game needs a **recent Chrome or Edge** on a computer.
- No sound before a click: browsers block it. Offer it, do not try to start it.
- Under `prefers-reduced-motion`, show the still waves.
- Keep the condensed font at 20 px or more, in lines of 70 characters at most. For long pages such as documentation, choose a second, wider text font. The project has not picked one.
- On a phone, set the title from the width and stack the sections; the margin formula already falls back to 4vw.

## Slides

Format 16:9, 1920 × 1080. On a slide of another size, keep the proportions.

| Element | Size | Weight | Colour |
|---|---|---|---|
| Giant word or number | 290 to 390 px | 800 | `#ffffff` |
| Slide title | 120 px | 800 | `#ffffff` |
| Subtitle | 54 px | 500 | `#e9e6f2` |
| Text | 40 px, 32 px at least | 500 | `#e9e6f2` |
| Caption, source | 28 px | 500 | `#8f88a8` |

Margins: 77 px left and right, 54 px at the top and bottom. Text on the left, starting from the top.

| Slide | Content |
|---|---|
| Cover | White wordmark in the centre, waves behind, date in muted text |
| Section | One giant word, waves at the bottom |
| Statement | One sentence at 120 px, nothing else |
| Key figure | A giant number and its caption |
| Image | Full-bleed capture, caption at the bottom left |
| Three columns | One per Lane, each under a 5 px line in its colour. Only when the subject really has three parts |
| Diagram | 3 px white or muted lines, right angles, labels with no boxes |
| Code | Monospace font, `#e9e6f2` on the background, one highlighted line in white |
| End | The d alone, the address of the game and of the repo |

- Install the font on the computer used to present, or embed it in the file. PowerPoint and Keynote need a TTF or OTF version; the npm package only holds web fonts.
- For charts, use the Lane colours for up to three series, and label each line directly. Do not rely on red against green alone.
- One transition at most: a short fade.

## On a light background

The identity is made for black. On white, the Lane colours have a contrast of 1.5 to 2.6: too low for text or thin lines. For a printed page or an imposed white template, use the **dark logo**, `#14111f` text, and colour only in large areas or inside a black image.

## Images

| Source | Content |
|---|---|
| [Reference images](web/e2e/__images__/rendu-reference.e2e.ts/) | Eight frozen views of the Highway, 1280 × 720, with the HUD in French: Notes, each kind of Zone, Euphoria. Checked against the code by the CI |
| `npm run captures`, in `web/` | Every screen, in English and French, 1920 × 1080 and 3840 × 1080 |
| `/?demo` on the dev server | A demonstration that plays by itself, handy for filming |
| `/?instant=8.25`, with `&euphorie` or `&theme=sober` | A frozen instant, in Euphoria or in another Theme. Other good ones: 3 (Notes), 12.2 (Freestyle Crossfade Zone), 17.6 (FX Zone), 20.3 (Scratch Zone), 22.7 (Forced Center Zone) |

- Captures in `web/captures/` are not in Git and go stale. **Run them again before publishing**: a purple grid or a 3D turntable means an image from before ADR 0022; striped plates or icons on the Highway mean one from before 23 December 2026.
- Captures use test Mixes ("Judge Taps"). For a public image, prefer a Shipped Mix.
- Keep images whole and unfiltered: no tilt, no device frame, no added glow.
- When a Mix is heard or named, credit it as in [content/CREDITS.md](content/CREDITS.md).

## What can be said

Facts to reuse as they are:

- dj-rro is an original, open-source turntable mixing game that runs in the browser.
- You follow the Chart with the platter, three buttons, the Crossfader and an effects dial.
- It has five Difficulties, from Beginner to Expert.
- You can import your own Songs. They stay in your browser.
- Everything is computed in the browser: the server only serves files.
- The code and the art are under MIT or Apache 2.0, at your option. Each Mix has its own licence.

Explain a project term the first time it appears: "a Stem, one of the three layers of the music". Name controllers only to say they work with the game, without their logos, and do not present dj-rro as linked to their makers or to another game.

## Checklist

| Do | Avoid |
|---|---|
| Black background, three lines, giant white type | Cards, boxes, rounded corners, drop shadows |
| One giant element per screen | Several titles competing |
| Lane colours for a Lane, a button or a set of three | A Lane colour as a general accent |
| White for what is selected | A coloured button background |
| Violet for Euphoria | Violet as a brand colour, purple grids |
| Glow on lines | Glow on text |
| The logo files as they are | Redrawing, recolouring or typing the logo |
| Original images from the game | Stock photos of DJs, vinyl or clubs |
