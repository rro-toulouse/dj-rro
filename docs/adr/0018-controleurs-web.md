# Controllers in the browser: keyboard, Xbox 360 turntable through the Gamepad API, Wii turntable through WebHID

The web v1 is played with the keyboard, the Xbox 360 turntable and the Wii turntable. MIDI (Web MIDI) will come later. Each adapter translates its controller into the same inputs as the current native adapters.

**Xbox 360 turntable** (wireless, with the wireless receiver for PC):
- Windows sees it as an XInput device of subtype 23, which Chrome and Firefox expose through the Gamepad API.
- Mapping, documented by the PlasticBand project:
  - platters: X and Y axes of the left stick;
  - Green/Red/Blue buttons: A/B/X, with the original turntable in bits 0 to 2 of the trigger;
  - Euphoria: Y;
  - effects dial and Crossfader: right stick.
- The platters only vary by ±64 out of ±32768: a dedicated calibration is needed.
- This is checked in the code of Chrome and Firefox, not yet on the hardware.

**Wii turntable**:
- It is read through WebHID (Chrome and Edge), and its extension is activated by register writes to the Wiimote.
- On Windows, sending output reports to the Wiimote is known to be fragile. A **throwaway prototype** is therefore the first milestone of the port.
- If it fails, a **native bridge** in `rro-cli` reads the turntable through `hidapi` and relays it to the game by WebSocket on localhost. The bridge only relays the turntable's data, with no game computation at all (ADR 0016). It runs outside the container, which has no access to Bluetooth on Windows.

**Rejected alternatives:**
- **The native bridge from the start for the Wii**: it would impose an executable on every player, even when WebHID is enough.
- **Dropping the Wii turntable from v1**: it is the turntable the project has used since M3.

Consequence: the Gamepad API is polled on every frame, not on events. The latency and scratch precision of the Xbox turntable will be measured during its milestone.

Source: grill of the web port and publication (2026-12-07).

**Amendment of 2026-12-07 (M10 verdict, `docs/hardware/wii-webhid.md`)**: the prototype met the four conditions, with WebHID on Chrome and Windows 11:
- successful init;
- 99.2 Hz, with a standard deviation of 2.98 ms;
- 10 minutes without a gap longer than 100 ms;
- reconnection on its own after sleep.

The Wii turntable therefore goes through WebHID, and the native bridge is abandoned. Pairing still has to be done once with Dolphin: the Windows tools require a PIN code that cannot be typed.

**Amendment of 2026-12-08 (M15 grill)**:
- **Xbox turntable detection declared by the player.** The Gamepad API does not expose XInput subtype 23, and the turntable has the same `id` as an Xbox 360 controller. The player therefore declares in the Settings that a controller is a turntable. A heuristic on the `id` and the axes will only be added if the hardware shows a reliable signature.
- **A single active Input Device.** Each Turntable State is complete, so several devices are not merged. The active device is chosen in the Settings, and a connected turntable is the default. The keyboard always keeps Escape. The `InputDevice` interface and its registry are generic, so that a MIDI Input Device can be added later without touching the Performance.
- **Decoding in Rust by a pure decoder per device type.** It is a struct with no feature, compilable to wasm32, `(octets, t_us) → Option<TurntableState>`, exposed by `rro-web` and also called by the native transport. The transport (WebHID, init, reconnection) stays in TS. The Xbox turntable, which has no raw bytes, is mapped in TS. The common trait will only be extracted at the second decoder.
- **Gamepad API latency measured, not compensated.** M15 displays the age of the samples and their rate. Compensation will only come if scratching lacks precision.
- **Generic Turntable Calibration**: each type declares its steps. The `calibrations` Setting is indexed by type.

**Amendment of 2026-12-29 (PS3 turntable grill)**: the web game will also read the PS3 turntable, through its USB dongle.
- **WebHID, not the Gamepad API.** According to the PlasticBand project, the dongle is a plain HID device (`12BA:0140`) that carries the Crossfader, the effects dial and the platter buttons in the accelerometer fields of its report, which the Gamepad API may not expose. WebHID gives the raw bytes, and recognises the turntable by its USB identifiers, with no declaration by the player. The price is the same as for the Wii: Chrome or Edge only.
- **A throwaway prototype first**, `prototypes/ps3-webhid/`: the report layout has not been checked on the hardware yet. WebHID is accepted if:
  - every control can be read;
  - 10 minutes pass with no gap longer than 100 ms, with the platter moving;
  - the page reopens the turntable without the picker after a reload;
  - the turntable reconnects after being turned off, and after the dongle is unplugged.

  If one of them fails, the decision is taken again; the native bridge is not an automatic fallback.
- **Its own type**, `"ps3"`, with its own Turntable Calibration: the platter scale and the Crossfader direction differ from the Xbox 360 turntable.
- **Second decoder**: it is the one that extracts the common trait, before the Xbox 360 turntable on macOS.
- **Scope**: the web game only, not `rro-cli`. Windows 11 is the checked target; macOS and Linux are documented as not tried.

**Verdict of 2026-12-29 (`docs/hardware/ps3-webhid.md`)**: WebHID is kept for the PS3 turntable, although one condition fails: Chrome forgets the permission as soon as the dongle is unplugged.
- **One click per plug-in.** The dongle has no serial number, so Chrome only grants a temporary permission. The Settings offer to reconnect the turntable to a player who has already used it. The Gamepad API is not a fallback: on Windows, Chrome leaves out the Crossfader and the effects dial of this device. A native bridge would ask every player to install a program.
- **Turntable turned off.** The dongle keeps sending a perfectly neutral report. Crossfader and effects dial both at exactly 512 for half a second count as a disconnection, and the keyboard takes over.
- **Both platter sides are merged**, speeds and buttons: only one is mounted, so the side is neither asked nor detected.
- **No smoothing of the Platter Speed** in the decoder: the engine already smooths it. The effects dial goes through the principle of the Wii filter (circular median, then hysteresis), tuned for 1024 positions.
- **Turntable Calibration**: rest, Crossfader, then 5 turns **in each direction**, because the two directions differed by 20 % in the captures.
- **The red button is decoded from the documentation only**: the author's turntable never sends it.
- **No Euphoria light**: none of the commands tried turned it on.
- **The Xbox 360 turntable is left as it is**, for want of hardware to test it. The PS3 turntable may therefore show up in its list of controllers.

**Amendment of 2027-01-01 (MIDI grill)**: the web game will also read MIDI controllers (mixers, pads), through Web MIDI. The reference controllers are a DDJ-RB and an APC Key 25, on macOS and Windows.
- **A throwaway prototype first**, `prototypes/midi-web/`. Web MIDI is accepted if, in Chrome, with both controllers and on both systems:
  - every useful control can be read;
  - 10 minutes pass without a freeze, with a jog turning;
  - the controller comes back after being unplugged;
  - the permission survives a reload.

  It also records what happens without the manufacturer's driver, and with other DJ software open.
- **Decoding in Rust**, by the decoder `rro-cli` already uses, exposed by `rro-web`. The transport (Web MIDI, permission, reconnection) stays in TS. Older Mapping files stay readable.
- **The Mapping covers the actions of the keyboard**: a pad can stand in for Crossfader left or right, scratch forward or backward, and Rewind, so a pad controller is playable alone. In the menus, such a Crossfader pad moves one step per press. The pause can be mapped too, as an option; Escape still works.
- **Several messages per action**, notes or CCs. A message serves one action only: giving it to another takes it from the first, and the page says so. Green, Red and Blue are required; the page lists what else is missing and its effect.
- **All the jogs drive one Platter Speed.** One Deck per jog was rejected: it would change the engine, the Judge and the Recordings. Touching a jog does nothing by itself.
- **Learning**: a guided assistant the first time, then a list of actions to correct. The jog is learnt over 5 turns in each direction; the other jogs are added with the same values.
- **Shipped Mappings**, only for controllers that have been tested, the DDJ-RB first. A Mapping belongs to the name of the MIDI port, and is part of the exported save.
- **Automatic choice**: turntables first, then MIDI controllers that have a Mapping, in order of connection, then the keyboard. A MIDI piano without a Mapping never takes over.
- **Permission** asked only from a button in the Settings; once granted, controllers are found at launch.
- **The driver cannot be detected**: a page only sees the ports. With no port, it says to check the cable and the power, then the manufacturer's driver.
- **Crossfader position unknown until it moves**: the centre is assumed, and a notice asks the player to move it at the start of a Performance. The last position is kept from one Performance to the next. A 14-bit Crossfader is read on its 7 high bits.
- **Out of scope**: the lights of the pads, whose messages depend on each model.
