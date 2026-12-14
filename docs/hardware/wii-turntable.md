# Wii turntable: HID capture

Hardware sheet for milestone M3 (CA-14): capture (#57), calibration (#58) and play with `rro-cli play --wii` (#59), validated on 2026-11-26.

## Hardware
- **Wiimote**: original RVL-CNT-01 (PID 0x0306), built-in Windows 11 Bluetooth (Microsoft stack, Intel Wireless Bluetooth adapter). No DolphinBar.
- **Turntable**: Wii turntable, plugged into the Wiimote, **mounted on the right**.

## Pairing
1. In Dolphin, Controllers tab: **"Emulate the Wii's Bluetooth adapter"** mode, Wiimote 1 set to **"Real Wii Remote"**. Do not switch to "Passthrough", which takes over the whole Bluetooth adapter.
2. Tick **"Continuous Scanning"**, then press the red **SYNC** button of the Wiimote once, under the battery cover. Wait, without touching anything, until a single LED stays lit.
3. Untick "Continuous Scanning" and **close Dolphin**, which otherwise keeps the Wiimote.
4. Windows shows "Nintendo RVL-CNT-01" under Bluetooth, with a "Contrôleur de jeu HID" and a "Périphérique HID Bluetooth". After it powers off, pressing a button is enough to reconnect it.

"Refresh", "Sync" and "Reset" are not enough: the last two are reserved for Passthrough mode. Pairing happens while Dolphin is scanning continuously.

## Observed protocol
- **Initialisation without encryption** (0x55 at 0xA400F0, then 0x00 at 0xA400FB): it works. All commands go through `WriteFile`.
- **Extension identifier**: `03 00 A4 20 01 03`, as given by WiiBrew and Dolphin. The initialisation checks it.
- **Report mode**: 0x32, continuous.
- **Rate**: **99 Hz** on average (mean Δt of 10.1 ms), with a standard deviation of about 2.9 ms, measured over 10 s at rest and on each capture.

## Byte map: confirmed
The capture confirms the WiiBrew table:
- **Buttons are active low** (bit at 0 = pressed). At rest, bytes 4 and 5 are `FE FF`: unused bits are also at 1, and the decoding ignores them.
- **Buttons, in capture order**: green = byte 5 bit 5, red = byte 4 bit 1, blue = byte 5 bit 2, Euphoria = byte 5 bit 4, + = byte 4 bit 2, − = byte 4 bit 4.
- **Crossfader**: from 0 (fully left) to 15 (fully right), 8 at rest.
- **Right turntable (RTT)**: positive clockwise, negative anticlockwise. The left turntable (LTT) stays at 0 when the platter is mounted on the right.
- **Stick**: centred at SX = 31, SY = 32.

Report at rest: `1F 20 50 80 FE FF`.

## Quirks to take into account
- **The effects dial turns endlessly.** Its 5-bit value (0 to 31) is an absolute position that varies continuously. It is expected to wrap from 31 to 0 on each turn, but the capture, which stayed between 9 and 23, has not shown it yet. Its 3 low bits are noisy when it sits between two detents. Consequences: min and max bounds make no sense for this dial, and the effects (M5) will have to work on changes, handling the wrap from 31 to 0.
- **The turntable overflows at high speed.** RTT is a 6-bit integer (−32 to +31 ticks per report). A fast rotation goes beyond +31, and the value is then read with the wrong sign: a single −30 in the clockwise capture. Anticlockwise, the value saturates at −31.
  - **In-game correction** (M4, #72): `WiiTurntableInput` corrects each report before computing the Platter Speed. Among `v`, `v + 64` and `v − 64`, it keeps the value closest to the previous one (`calibration::PlatterUnwrap`, which the calibration also uses). The correction restarts from zero on a 0x20 status report (extension plugged back in) and on each opening. Since #90, a corrected value must stay plausible, at most 47 ticks per report (~5.4 turns/s): without this bound, a sudden stop after a sharp backward move made a small rebound (+2) read as −62, and the correction stayed stuck at −64. The turntable then seemed to spin at −7 turns/s while still, and the Rewind gesture no longer re-armed.
  - **The −30 in the capture is isolated**: its neighbours are `7, 3` before and `3, 2` after. So it is not the end of a sustained fast rotation, but a one-report spike, which the correction reads as +34, in the direction of the gesture. Small backward moves of the hand (−1 to −6 ticks) stay negative. A one-report spike is worth about 4 turns/s for 10 ms; nothing of the kind was heard when listening (#74), so no spike filter for now.
- **The platter buttons get touched while turning it**: the turntable captures contain accidental presses on green, red and blue.

- **The turntable sensor moves in steps of about 4 ticks**: the most frequent non-zero values are 4 and 5 (−4 and −5 anticlockwise), i.e. about 216 steps per turn. At slow speed, 64 to 71 % of reports are therefore 0, even during a continuous rotation. The speed of a single report is therefore not usable: since #74, `WiiTurntableInput` publishes the sum of the ticks of a sliding window, divided by its duration. The window is 80 ms by default (`WiiOptions::platter_window`, option `--platter-window` of `play`).

## Euphoria LED
Writing 0x01 at 0xA400FB turns the LED on, and 0x00 turns it off. Confirmed by eye on 2026-12-07 through WebHID (`wii-webhid.md`).

## Reference captures
`engine/tests/hardware/wii/` (see its `README.md`): rest, crossfader, turntable clockwise and anticlockwise, buttons, dial. They are replayed by `rro-adapters/tests/wii_captures.rs`.

## Calibration
It is done with `rro-cli wii-calibrate` and saved in `%APPDATA%\rro\settings.json`, section `"wii"`. Two sessions took place on 2026-11-26:

| Measurement | 1st session | 2nd session (kept) |
|---|---|---|
| Mounted side | right | right |
| Crossfader | 0 to 15 | 0 to 15 |
| Turntable | 4,160 ticks for 5 turns (832 per turn) | 4,314 ticks for 5 turns (**863 per turn**, `turns_per_tick` = 0.001159) |
| Rate | 120.6 Hz (skewed, see below) | **99.5 Hz** |
| Button polarity | as expected | as expected |

- **Ticks per turn**: about 830 to 865. The 4 % gap between the two sessions comes from counting the turns by hand and from small backward moves of the hand. At a slow speed of 1 turn/s, the turntable gives about 8.6 ticks per report, far from the overflow at ±31 ticks: that only starts at about 3.6 turns/s.
- **Skewed rate of the 1st session**: while an instruction was being read, Windows held back the Wiimote's reports, which all arrived at once at the start of the measurement. The wizard now drains these pending reports (`drain_pending`) before each step.
- **Effects dial**: no bound is calibrated, since it turns endlessly. Its position is normalised as `ed / 31`.

## Playing with `rro-cli play --wii`
Validated by listening on 2026-11-26, on `sinus-3-lanes` (CA-13):
- the calibration is read back from `settings.json`, and the turntable connects at startup;
- **turntable crossfader**: fully left, Blue is cut; fully right, Green; in the centre, all three Stems are audible;
- the status line follows the **Platter Speed** (in turns/s, signed by the direction of rotation) and the **buttons**, while playing as well as paused;
- the keyboard stays active (P to pause, Q to quit). As long as the turntable sends its states, every 10 ms, its crossfader is in control: the last state received wins, until the `InputMapper` exists.

**Scratch**, validated by listening on 2026-11-27 on the `scratch` Mix with `--difficulty expert` (M4, CA-12):
- in a Scratch Zone, with the Lane's button held, the Deck follows the turntable forwards and backwards, and the status line shows `Green SCRATCH ×…` or `Blue SCRATCH ×…`;
- outside a Zone, turning the turntable does not change the sound;
- default settings kept after listening: turntable window of 80 ms, 20 ms smoothing in the engine, reference speed of 0.4 turn/s. They are set with `--platter-window`, `--scratch-smoothing` and `--scratch-ref`.

If the Wiimote is missing at startup, `play --wii` says so and carries on with the keyboard. If it disconnects during playback, the status line shows `WIIMOTE DÉCONNECTÉE`.

## Playing in Unity
Since M7b, the « Platine Wii » menu entry opens the turntable on the Rust side, with the calibration from the `"wii"` section of the same `settings.json`. While it is open, the keyboard is no longer read, except Escape for pause. If it fails to open, the HUD shows the error and the Performance is played with the keyboard. Validated by the user on a full Mix, Performance played from start to end on 2026-11-30 (PRD M7b, §8).
