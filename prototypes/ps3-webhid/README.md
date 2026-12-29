# PS3 turntable over WebHID: throwaway prototype

Checks on the hardware that WebHID is enough for the PS3 turntable (ADR 0018, amendment of 2026-12-29), and records the captures the Rust decoder will be tested with. To be removed once the adapter lives in `web/src/jeu/`.

1. Plug the dongle in, put batteries in the turntable, turn it on and pair it with the dongle.
2. Run `node prototypes/ps3-webhid/serveur.mjs`.
3. Open `http://127.0.0.1:8091` in Chrome or Edge, and follow the page (in French).

The server only listens on `127.0.0.1`. It writes to `engine/tests/hardware/ps3/`: one `.jsonl` file per gesture and `verdict.json`. Recording a gesture again keeps the previous file, renamed with the time (`boutons.<ms>.jsonl`).

Each line of a capture is an input report, without a report identifier: `{"t_us": <µs since the start>, "data": "<bytes in hex>"}`.

`node --test prototypes/ps3-webhid/rapport.test.js` checks the layout, taken from [PlasticBand](https://github.com/TheNathannator/PlasticBand/blob/main/Docs/Instruments/Turntable/PS3.md), on hand-made reports: only the captures can confirm it.
