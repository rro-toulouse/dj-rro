# Encoding a Stem in Opus, in the browser

An imported Mix keeps its Stems in Opus, 48 kHz stereo, 128 kbit/s, like the Shipped Mixes (ADR 0016, ADR 0019). The code is in `web/src/import/`; no dependency.

| Module | Role |
|---|---|
| `encoder-stem.ts` | `encoderStem(gauche, droite)`: a whole Stem, in a Web Worker of its own. The channels are transferred, not copied: they are empty afterwards. |
| `encodeur-opus.ts` | `EncodeurOpus`: block by block (`ecrire`, then `finir`), with WebCodecs. For code that already runs in a Worker and produces a Stem in pieces. |
| `ogg-opus.ts` | `EcrivainOggOpus`: the Ogg container (RFC 3533 and 7845) around the packets. |

**Exact length.** The encoder delays the audio (312 frames in Chrome) and gives this pre-skip in its `OpusHead`. Silence is added after the end to push the last frames out, the packets that start after the end are dropped, and the last granule position is pre-skip + length: the decoder cuts at the exact frame.

**Same bytes.** The Ogg serial number is fixed, where ffmpeg draws it at random. In a given browser, the same audio gives the same file, hence the same Fingerprint. Another browser version may encode differently.

**Errors** (`erreurs.import.*`): `opusImpossible` when the browser cannot encode Opus, before the channels are transferred; `encodage` when the encoding fails.

**Tests.** `web/tests/import/ogg-opus.test.ts` reads the container back and has `rro_page.wasm` validate it. `web/e2e/encodage-opus.e2e.ts` encodes in Chrome and decodes with `decodeAudioData`: length to the frame, no offset, difference from the source at most 1.5 times that of ffmpeg on the golden Stems.

**Speed**, measured once in headless Chrome on the development machine (2026-12-21): three 10-minute Stems at a time in 3.7 s, 9.7 MB each.
