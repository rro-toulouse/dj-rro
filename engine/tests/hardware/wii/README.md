# Wii turntable captures

These captures were recorded on 2026-11-26 with `rro-cli wii-dump --record`, on an RVL-CNT-01 Wiimote paired through Dolphin (SYNC button), with the turntable **mounted on the right**. Each line is a 0x32 report: `{"t_us": <µs depuis le début>, "ext": "<6 octets d'extension>"}`. The tests in `rro-adapters/tests/wii_captures.rs` replay them.

| File | Duration | Gesture |
|---|---|---|
| `repos.jsonl` | 10 s | No contact. |
| `crossfader.jsonl` | 8 s | Crossfader slowly fully left, then fully right, then back towards the centre. |
| `platine-horaire.jsonl` | 8 s | Platter turned clockwise, at a steady speed. The hand sometimes pressed the platter buttons. |
| `platine-antihoraire.jsonl` | 8 s | Same gesture, anticlockwise. |
| `boutons.jsonl` | 15 s | One button at a time, about 0.5 s each, a pause of about 1 s between two: green, red, blue (platter), Euphoria, +, −. |
| `dial.jsonl` | 8 s | Effects dial turned one way, then the other. This dial turns **endlessly**, with no end stop. |

## WebHID captures (`webhid/`)

Recorded on 2026-12-07 by the M10 prototype page (`prototypes/wii-webhid/`, removed in M15) under Edge, with the same Wiimote and the same gestures, in the same format. See `docs/hardware/wii-webhid.md`. They are replayed by `rro-adapters/tests/wii_decodeur.rs`, `rro-web/tests/wii.rs` and, in the game page, by the fake `navigator.hid` of `web/e2e/wii.e2e.ts`.

- **Shorter durations**: `crossfader` and the two `platine-*` last about 5 s, and `boutons` about 9 s.
- **Crossfader**: it starts on the left and ends on the right.
- **Button order**: Euphoria, −, +, green, red, blue.
- **Dial**: its position at rest is 27, instead of 20 in M3.
