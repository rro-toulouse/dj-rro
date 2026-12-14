# The engine runs in WASM in an AudioWorklet

In the browser, `rro-core` is compiled to WebAssembly with **stable** Rust, and it runs alone in an AudioWorklet: `process()` advances the DSP graph by one block on each call.

The application talks to it through two ring buffers of fixed-size messages, in a `SharedArrayBuffer`: commands go to the engine, Engine Events come back from it. At the start of each `process()`, the worklet's JS copies the received commands into the WASM memory. At the end, it publishes the Engine Events. The buffers are allocated once, at load time. The audio thread rule (no allocation, no lock, no blocking call) therefore applies to the worklet's JS too.

A new adapter, `rro-web` (wasm-bindgen), replaces the FFI crate.

The `SharedArrayBuffer` requires cross-origin isolation: the container and the host send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (ADR 0016).

**Rejected alternatives:**
- **WASM threads with shared memory, with `rtrb` as it is or the `audioworklet` backend of `cpal`**: they need nightly Rust and `-Zbuild-std`, a hurdle for every contributor who clones the repo.
- **`postMessage` between the application and the worklet**: each message allocates on the audio thread, and the JS garbage collector can run there.
- **Rewriting the engine in TypeScript**: we would lose a tested core and its golden WAVs.

Consequences:
- `cpal` (ADR 0002) stays for `rro-cli`, the native test bench, and the in-house DSP graph does not change.
- The golden WAVs remain the reference. A Playwright test compares the AudioWorklet's render (`OfflineAudioContext`) with the Rust output.

Source: grill of the web port and publication (2026-12-07).

**Amendment of 2026-12-07 (M12 grill)**: `rro-web` is the worklet's WASM binary. It exposes `extern "C"` functions (pointers into linear memory, no strings) and does not use `wasm-bindgen`, whose JS glue assumes `fetch` and `TextDecoder`, which are missing from the `AudioWorkletGlobalScope`. The main-thread WASM code (Judge, import) is another binary, decided at its milestone. The Stems' PCM is transferred to the worklet, which copies it into the WASM memory outside `process()`: this memory is not shared, and only grows when a Mix is loaded.

**Amendment of 2026-12-07 (M13 grill)**: the main-thread WASM binary is `rro-page`, separate from `rro-web`. It too exposes `extern "C"` functions, without `wasm-bindgen`, and provides the Judge and the Timeline as flat arrays, read by the highway: the Chart has only one parser. `web/scripts/build-wasm.mjs` builds both binaries. A single binary, instantiated in the worklet and on the main thread, would have shared nothing, since each instance has its own memory.
