# Shared WASAPI output: buffer size and reported latency

Measurements for PRD M1 (CA-20), taken with `CpalBackend` (cpal 0.18.2, WASAPI host, shared mode) on the default output of the development machine.

## Measurements of 2026-11-25

| Measurement | Value |
|---|---|
| Rate of the default output | 48,000 Hz, `f32` (accepted by `check_output`) |
| `BufferSize::Fixed(128)` | Accepted by cpal when the stream is built |
| Size of the buffers received by the callback | **480 frames** (10 ms), on every callback |
| Reported latency (`playback − callback`) | **≈ 2,230 to 2,310 frames** (≈ 46 to 48 ms) |

## Method
- `cargo nextest run -p rro-adapters --features cpal --run-ignored only -E 'binary(cpal_sortie)' --no-capture` prints these values. In this run: `Fixed(128) accepté : Some(true), buffer obtenu : 480 frames, latence annoncée : 2313 frames`.
- `cargo run -p rro-cli -- play engine/tests/golden/mixes/sinus-3-lanes` prints the buffer size and the latency about once a second. It reads 480 frames, and a latency between 2,227 and 2,249 frames.

## Findings
- **The 128 frames requested are not honoured in shared mode.** cpal accepts `Fixed(128)`, but the Windows audio engine imposes its own period of 10 ms. Going below 10 ms would need WASAPI exclusive mode or another host (ASIO). This will be decided by measuring the loopback latency (WORKFLOW §3.1).
- **The reported latency is about 47 ms.** It is corrected in the Song Position (CA-12). Its accuracy is not checked here: the loopback measurement and the calibration offset will deal with the remaining gap (PRD M1, open question).
- **Commands can wait up to 10 ms.** With 480-frame callbacks, a transport command takes effect at most 10 ms after it is sent, against the 2.7 ms targeted with 128-frame buffers.
