# Separation in the browser: prototype results

Throwaway prototype for #7, run on 2026-12-21. The code is not kept; the figures and the recommendation are.

## Recommendation

- **Do not ship `htdemucs`.** It runs well in the browser, but the licence of its weights does not allow it.
- **Spleeter 4 stems is the only candidate whose weights are announced as MIT**, and it is clearly worse, mainly on the vocals.
- **Listen before starting #14.** If Spleeter does not isolate the vocals well enough for the Crossfader, keep the Import of separated Stems only, and ask Meta for a licence or look for another model.

## Licence of the weights

Read in the original sources. This is not legal advice.

| Model | What the source says |
|---|---|
| `htdemucs` | The author: the weights "are not covered by the MIT license, and are provided only for scientific purposes" ([demucs#327](https://github.com/facebookresearch/demucs/issues/327)). The README of [adefossez/demucs](https://github.com/adefossez/demucs) says their licence is not clear. The "MIT" tag of third-party ONNX exports cannot change this. |
| Spleeter | The [JOSS paper](https://github.com/deezer/spleeter/blob/master/paper.md) by Deezer: source code and pre-trained models are distributed under a MIT license, trained on Deezer's internal datasets. The README names only the code, and Deezer has not answered [spleeter#898](https://github.com/deezer/spleeter/issues/898). |
| Open-Unmix `umxl` | Non-commercial only (CC BY-NC-SA 4.0). `umxhq` states no licence and is trained on MUSDB18-HQ. |

## Measurements

Windows 11, i9-14900KF, RTX 4080 SUPER, Chromium from Playwright (headless), `onnxruntime-web` 1.31.1. One machine: a weaker GPU was not tried.

Models: [monteslu/htdemucs-web-onnx](https://huggingface.co/monteslu/htdemucs-web-onnx) (21 pieces, mostly fp16) and [Best-Practice/spleeter-4stems-onnx](https://huggingface.co/Best-Practice/spleeter-4stems-onnx) (fp16, modelled up to 11 kHz). Both are third-party exports, to be rebuilt from the original weights before shipping anything.

| | `htdemucs`, WebGPU | Spleeter, WebGPU | Spleeter, CPU (WASM) |
|---|---|---|---|
| Model download | 126 MB | 79 MB | 79 MB |
| Model loading (local files) | 1.7 to 1.9 s | 1.5 to 1.8 s | 1.2 to 1.6 s |
| Separation, 4 min | 25 s | 17 s | 24 s |
| Separation, 10 min | 62 s | 41 s | 57 s |
| `htdemucs` on the CPU, 4 min | 285 s (renderer: 2.0 GiB) | – | – |
| Renderer private memory, 4 / 10 min | 925 / 1496 MiB | 867 / 1433 MiB | 1036 / 1651 MiB |
| GPU process private memory | 2.2 GiB | 0.4 GiB | – |
| GPU memory added | 1.7 GiB | 0.6 to 0.9 GiB | – |

The renderer memory includes the input and the three output Lanes in 32-bit float, read before writing them out. The download of `onnxruntime-web` (15 to 30 MB of WASM) comes on top. The CPU runs used the default thread count of `onnxruntime-web`. `htdemucs` on the CPU was measured on 4 min only; it gives the same result as on WebGPU.

## Quality

The sources are the sum of the three Stems of three personal Mixes, themselves made with Demucs: one of 4 min, and a 10 min montage. The reference is `tools/split-stems.ps1` run on the same source. **This favours `htdemucs`.** The figure is the signal-to-difference ratio of each Lane against the reference, for 4 min / 10 min:

| Lane | `split-stems.ps1` against itself (4 min) | `htdemucs` | Spleeter |
|---|---|---|---|
| green (vocals) | 12.4 dB | 11.6 / 12.2 dB | −2.2 / −4.7 dB |
| blue (other) | 22.7 dB | 22.3 / 23.1 dB | 7.7 / 6.5 dB |
| red (drums and bass) | 26.8 dB | 27.2 / 30.7 dB | 13.1 / 15.8 dB |

- `htdemucs` in the browser differs from the reference no more than the reference differs from a second run of itself.
- Spleeter leaks into the vocals: where the reference has no voice, its green Lane sits at about −30 dBFS (`htdemucs`: −57 to −62 dBFS).
- Spleeter's three Lanes add up to the source (144 dB), and WebGPU and CPU agree (33 dB on green): the gap is not an obvious bug of the port. It was not compared with Deezer's TensorFlow Spleeter.
- Nobody has judged these by ear yet.

## What #14 needs to know

- The STFT, iSTFT, masks and overlap-add are not in the ONNX graphs: the game has to write them.
- `htdemucs`: 7.8 s segments, 25 % overlap, and normalisation over the whole Song. Piece 0 needs some nodes pinned to the CPU, or WebGPU returns NaN.
- Spleeter: the CPU fallback is fast on this machine, so no confirmation of several tens of minutes would be needed.
- A 16 kHz variant of Spleeter exists (`.wide` files); it was not tried.
