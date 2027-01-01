# MIDI controllers over Web MIDI: throwaway prototype

Checks on the hardware that Web MIDI is enough for MIDI controllers (ADR 0018, amendment of 2027-01-01), and records the captures the Rust decoder and the Shipped Mappings will be tested with. To be removed once the adapter lives in `web/src/jeu/`.

1. Plug the controller in.
2. Run `node prototypes/midi-web/serveur.mjs`.
3. Open `http://127.0.0.1:8092` in Chrome, and follow the page (in French).

Do it once per controller and per operating system. The server only listens on `127.0.0.1`. It writes to `engine/tests/hardware/midi/<system>-<port name>/`: one `.jsonl` file per gesture and `verdict.json`. Recording a gesture again keeps the previous file under a dated name.

Each line of a capture is a MIDI message: `{"t_us": <µs since the start of the capture>, "data": "<bytes in hex>"}`. Clock and active sensing messages are left out.

`node --test prototypes/midi-web/messages.test.js` checks the decoding and the measurements on hand-made messages.
