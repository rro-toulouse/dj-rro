# PS3 turntable over WebHID: verdict of the prototype

Trials run on 2026-12-29 with the `prototypes/ps3-webhid/` page (ADR 0018), since removed: its transport lives in `web/src/jeu/ps3/`. They used Windows 11 and Chrome 159, with one turntable mounted on the right and its USB dongle (`12BA:0140`).

## Verdict: WebHID is kept, with one click per plug-in

| Condition | Result | |
|---|---|---|
| Every control can be read | All but the red button | ⚠️ |
| 10 minutes with no gap > 100 ms | 600 s, 60,016 reports, 100.0 Hz, standard deviation of 3.53 ms, largest gap 62 ms. Whether the platter was moving was not recorded | ✅ |
| Reopened without the picker after a reload | Yes | ✅ |
| Reconnects after the dongle is unplugged | No: the picker is needed again | ❌ |
| Reconnects after the turntable is turned off | Yes, without the picker: the dongle never stops sending | ✅ |

## Report

27 bytes, no report identifier. The layout is the one documented by PlasticBand (`Docs/Instruments/Turntable/PS3.md`).

| Bytes | Content | Seen in the captures |
|---|---|---|
| 0 | Buttons: square, cross, circle, Euphoria (bits 0 to 3) | Green also sets cross, blue also sets square |
| 1 | Select (bit 0), start (bit 1), PS (bit 4) | All three |
| 2 | Directional pad, 15 at rest | At rest only |
| 5, 6 | Left and right Platter Speed, 128 at rest, + clockwise | Right side only |
| 19-20 | Effects dial, 10 bits, little-endian, endless | 0 to 1016 |
| 21-22 | Crossfader, 10 bits, little-endian, 0 on the left | 0 to 1022 |
| 23-24 | Platter buttons: green, red, blue in bits 0 to 2 (right) and 4 to 6 (left); 0x0200 at rest | Green and blue, right side |

## What was observed

- **Platter**: about ±8 at half a turn per second, so close to 0.1 turn/s per unit. It stays at 0 when nobody touches it. Five turns add up to 55.7 units·s clockwise and 46.3 anticlockwise: a miscount or an offset of the sensor, not settled.
- **Crossfader**: about 12 units of noise.
- **Effects dial**: about 15 units of noise at rest, and isolated jumps while turning, up to half the circle when it goes through zero.
- **Red button**: no byte ever changes when it is pressed, in two sessions. A fault in this turntable is likely, but not proven.
- **Turntable turned off**: the dongle keeps sending at 100 Hz, always the same neutral report, with the Crossfader and the dial at exactly 512 (`eteinte.jsonl`). A turntable that is on always has some noise on these two values.
- **Euphoria light**: nothing lights up with the output report `91 01 01 00 00 00 00 00`, sent once, repeated, or after the player 1 light. Chrome refuses it as a feature report. The LED itself may be at fault.

## Why the permission is lost

Chrome keeps a WebHID permission by serial number. Without one, it is tied to the current connection (`CanStorePersistentEntry` in `chrome/browser/hid/hid_chooser_context.cc`). Windows shows no serial number for this dongle.

The Gamepad API needs no permission, but on Windows Chrome leaves out the axes whose usage page is vendor-defined (`QueryAxisCapabilities` in `device/gamepad/raw_input_gamepad_device_win.cc`), and the Crossfader, the effects dial and the platter buttons are among them.

## Not checked

- The red button, the left side and the directional pad.
- macOS, Linux, Edge, another turntable or dongle.

## Decoder

The Rust `Ps3Decoder` (`rro-adapters`, exposed by `rro-web`) turns these reports into Turntable States. The captures are replayed by `rro-adapters/tests/ps3_decodeur.rs` and `rro-web/tests/ps3.rs`. Its default scale, 0.1 turn/s per unit, comes from this single turntable: the calibration replaces it.

## In the game

The transport is in `web/src/jeu/ps3/`. The player chooses the turntable in the Settings, under Controls, and chooses it again after each time the dongle is unplugged. When the turntable is turned off, the keyboard takes over; the turntable comes back on its own once it is on again. `web/e2e/ps3.e2e.ts` replays the captures through a fake dongle.

## Calibration

The guided calibration has four steps: rest, Crossfader, 5 turns clockwise, 5 turns anticlockwise. The Rust `Ps3Calibrator` measures the raw reports, and `web/src/jeu/ps3/calibration.ts` turns them into the settings:
- the dead zone is the largest speed seen at rest, refused above 3 units;
- the Crossfader ends are 12 units inside the extremes, so that the noise against a stop still gives ±1;
- each direction has its own scale: 5 turns divided by the accumulated speed. On the captures, 0.0898 turn/s per unit clockwise and 0.1079 anticlockwise.
