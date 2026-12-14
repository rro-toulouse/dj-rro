# Wii turntable over WebHID: verdict of the M10 prototype

Sheet for milestone M10 (ADR 0018). The trials were run on 2026-12-07 with the `prototypes/wii-webhid/` page, removed in M15 (#324): its transport lives in `web/src/jeu/wii/`.

## Verdict: WebHID is enough

The four conditions of the PRD are met. The web game will read the Wii turntable over WebHID, **without a native bridge**.

| Condition | Threshold | Measurement | |
|---|---|---|---|
| **Init** | succeeds with Dolphin closed, identifier checked | Succeeded at the first try, with no variant (report `0x15` sent, no delay between writes): 53 ms through the picker, 76 ms on reopening, 78 ms after sleep. Identifier `03 00 A4 20 01 03` checked | ✅ |
| **Rate** | 99 Hz ± 5 %, standard deviation ≤ 4 ms | 99.2 Hz, standard deviation of 2.98 ms over 10 min (Chrome) | ✅ |
| **Stability** | 10 min with no disconnection and no gap > 100 ms | 601.7 s, 59,681 reports, largest gap 68.5 ms, no gap > 100 ms, no disconnection | ✅ |
| **Reconnection** | reload without the picker; wake after sleep | Reload: reopened without the picker (`getDevices`). Sleep: disconnection detected, reconnects by itself when a button is pressed, new init succeeded, data received again | ✅ |

For comparison, `hidapi` gave 99 to 99.5 Hz in M3, with a standard deviation of about 2.9 ms (`wii-turntable.md`). WebHID adds neither irregularity nor loss.

## Hardware and software

- Windows 11, Microsoft Bluetooth stack, the M3 adapter.
- Original Wiimote RVL-CNT-01 (PID 0x0306), paired through Dolphin, turntable mounted on the right.
- Google Chrome 158 for the rate, stability and reconnection measurements; Microsoft Edge for the captures.

## What was observed

### Init
The `rro-adapters` sequence (`wii/transport.rs`) goes through `HIDDevice.sendReport` unchanged. WebHID strips the report identifier, hence the index offsets:
- acknowledgement `0x22` carries the acknowledged report in `data[2]` and the error in `data[3]`;
- the extension identifier is in `data[5..11]` of the `0x21` response;
- the extension is in `data[2..8]` of the `0x32` report.

### Sleep and reconnection
When the Wiimote powers off:
- `sendReport` is rejected (`NotAllowedError: Failed to write the report`), without blocking;
- then `navigator.hid` emits `disconnect`.

When a button is pressed, `navigator.hid` emits `connect`. The page then reopens the device and runs the init again. Two `0x20` status reports follow, to which the page responds by restarting `0x32` mode (like `next_extension`).

### Euphoria LED
Writing 0x01 at 0xA400FB **turns on** the LED, and 0x00 turns it off. Confirmed by eye. This answers the open question of PRD M3.

### Pairing without Dolphin: impossible
- In **Settings > Bluetooth**, the Wiimote does not appear in the list.
- Through **`control printers` > Add a device**, it appears, but Windows requires a PIN and refuses an empty field. This code is made of bytes of a Bluetooth address, impossible to type on a keyboard.
- A reconnection after pressing SYNC was observed once, without being reproducible.

Pairing therefore has to be done **once with Dolphin**, as described in `wii-turntable.md`. The player docs will have to explain it step by step. A pairing tool that calls the Windows Bluetooth API, as Dolphin does, remains an option for later.

### WebHID captures
Six captures, made under Edge with the M3 gestures, are in `engine/tests/hardware/wii/webhid/`. They were replayed by the prototype's JS decoder (`wii.test.js`), removed in M15 along with the page (#324). They are now replayed by the Rust `WiiDecoder` (`rro-adapters/tests/wii_decodeur.rs`, `rro-web/tests/wii.rs`) and, in the game page, by a fake `navigator.hid` (`web/e2e/wii.e2e.ts`).

| Capture | Reports | Rate | Standard deviation | What it shows |
|---|---|---|---|---|
| `repos` | 1,018 | 99.7 Hz | 3.22 ms | Crossfader at 8, platters at 0, no button, stick at 31/32 |
| `crossfader` | 484 | 99.6 Hz | 3.17 ms | Full travel, from 0 to 15 |
| `platine-horaire` | 476 | 99.4 Hz | 3.82 ms | Sum of +5,787 ticks, at most +24 per report (no overflow) |
| `platine-antihoraire` | 534 | 99.6 Hz | 3.04 ms | Sum of −3,256 ticks, at most −22 |
| `boutons` | 884 | 99.6 Hz | 3.08 ms | Each of the six buttons appears on its own (gesture order: Euphoria, −, +, green, red, blue) |
| `dial` | 1,036 | 99.4 Hz | 3.51 ms | Positions from 2 to 31 |

- **The rest capture is not byte-for-byte identical to the M3 one**, and that is expected: the dial is an endless absolute position. Its value at rest depends on where it was left (20 in M3, 27 here), which changes bytes 2 and 3. All the rest of the decoded state is identical to M3: Crossfader, platters, stick, buttons. That is what the test checks. Criterion CA-3 of the PRD wrongly aimed at strict byte equality.
- **The dial does wrap from 31 to the small values**, which M3 had not seen yet. It is also very noisy: below about 18, it often jumps by more than 8 detents from one report to the next. WebHID passes the bytes through unchanged, so this noise comes from the turntable. The effects will have to filter the dial (to be handled with the adapter, in M15).
- **Timestamps are rounded to a tenth of a millisecond**: without cross-origin isolation, the browser reduces the precision of `event.timeStamp`. The game pages will be isolated (ADR 0014), and the precision will be better there.

## Not checked

- Wiimote Plus (RVL-CNT-01-TR, PID 0x0330).
- Other Bluetooth adapters and stacks, Windows 10, macOS, Linux.
- Edge over 10 minutes and after sleep (only the init and the captures were done there).
- Turntable mounted on the left.

## Consequences for M15

- **The Wii turntable goes through WebHID.** The native bridge is dropped (amendment to ADR 0018).
- **The adapter takes over the prototype's behaviour**:
  - `rro-adapters` init, `0x15` included;
  - reopening through `getDevices`;
  - reconnection on the `connect` event;
  - restarting `0x32` mode on a `0x20` report;
  - a rejection of `sendReport` is treated as a disconnection.
- **Decoding stays in Rust**, and the captures in `engine/tests/hardware/wii/webhid/` become test data for it.
- **The player docs** explain pairing through Dolphin.
