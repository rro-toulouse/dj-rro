# cpal audio output and in-house DSP graph, audio converted at import

The Rust core owns the audio thread: `cpal` opens the output and calls a DSP graph written in `rro-core` (playback of Stems in RAM, varispeed, Crossfader, FX, sampler, master bus). FMOD and Unity's audio were ruled out as the main engine, because we want a strict real-time thread that we control, testable offline, with no licence and no callback into C#. FMOD Core remains possible as a mere `AudioBackend` adapter. Compressed source audio formats are never read at run time: they are converted to 48 kHz FLAC at import.

**Amendment of 2026-12-07 (ADR 0014)**: in the browser, the DSP graph runs in an AudioWorklet, without `cpal`. `cpal` remains the audio output of the native `rro-cli` test bench.
