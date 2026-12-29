# PS3 turntable captures

Recorded on 2026-12-29 with the `prototypes/ps3-webhid/` page (since removed) under Chrome, turntable **mounted on the right**. Each line is an input report: `{"t_us": <µs since the start>, "data": "<27 bytes in hex>"}`. See `docs/hardware/ps3-webhid.md` for the layout.

| File | Duration | Gesture |
|---|---|---|
| `repos.jsonl` | 10 s | No contact, Crossfader on the right. |
| `crossfader.jsonl` | 12 s | Crossfader from the centre to the left, then to the right, then back to the centre. |
| `platine-horaire.jsonl` | 14 s | 5 turns clockwise. |
| `platine-antihoraire.jsonl` | 13 s | 5 turns anticlockwise. |
| `dial.jsonl` | 9 s | Effects dial turned one way, then the other. |
| `boutons.jsonl` | 7 s | One button at a time: green, blue, Euphoria, start, select. The red button of this turntable sends nothing. |
| `eteinte.jsonl` | 7 s | Turntable turned off, dongle plugged in. |
