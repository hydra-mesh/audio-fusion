# Browser candidate experiment

## Decision

AutoMix increased the imbalance between two overlapping voices by another 4.84 dB on this fixture. A higher whole-signal score can hide that loss. Keep the bounded mixer as a CPU baseline and evaluate the [recognizer results](BENCHMARK-REPORT.md) separately. GTCRN on **each** input is the most promising enhancement here. It adds one SIMD model state per source, an extra framing boundary and measurable delay. Its benefit to recognition on real speech remains unknown. Neither neural model nor the Rust engine is part of the production package.

## Reproduce

From the repository root, with Git, Node 24, eSpeak NG 1.52.0, FFmpeg 7.1.5, rustc 1.85.1 with the wasm32-unknown-unknown standard library, and LLVM wasm-ld 19 installed:

```sh
cd experiments
npm ci
npx playwright install chromium firefox webkit
WASM_LD=wasm-ld-19 bash prepare.sh
node run.mjs chromium
node run.mjs webkit
node run.mjs firefox
```

This separate developer experiment compiles the pinned upstream Rust source directly, without its C header generator, host or plugin. The wrapper only allocates scratch space. Playwright 1.56.1 serves local ESM and actual WASM bytes via intercepted requests. No microphone or external relay is involved. The runner masks navigator.gpu and checks SharedArrayBuffer visibility. The Linux WebKit run used a locally relocated Playwright launcher via WK with additional Debian libraries on the loader path. No inference runs in Node.

## Results

Eight seconds at 48 kHz. Both synthesized sentences start together, one per mic, without bleed. Loud and quiet RMS levels before noise are 0.04 and 0.01 across the full file. Each input adds independent seeded uniform noise (±0.01) and the same 100 Hz tone (peak 0.005). The last second contains only noise. [Generator](../experiments/prepare.sh) and [measurement code](../experiments/compare.js) specify the full fixture. This deliberately isolates gain allocation from clock, room and transport effects.

| Path | SI-SDR dB ↑ | Relative quiet gain dB | Noise tail dBFS | Lag samples | Chromium RTF | WebKit RTF |
|---|---:|---:|---:|---:|---:|---:|
| Arithmetic mean | 11.64 | +0.02 | −45.37 | 0 | 0.006 | 0.001 |
| AutoMix defaults, sum processed channels | 12.90 | −4.84 | −45.25 | 0 | 0.008 | 0.004 |
| GTCRN after mean | 13.02 | −2.41 | −89.54 | 890 | 0.198 | 0.178 |
| GTCRN before mean | 17.10 | −0.33 | −89.72 | 890 | 0.429 | 0.158 |
| RNNoise after mean | −1.11 | +1.83 | −145.81 | 960 | 0.478 | 0.249 |
| RNNoise before mean | 15.24 | −0.09 | −134.01 | 960 | 0.880 | 0.692 |

SI-SDR projects the output onto the clean mean after a 0–40 ms lag search using every 32nd reference sample. Quiet gain is the ratio of the two least-squares stem coefficients in dB. Zero preserves the original 12 dB difference. Gain ratios alone can be misleading on severely distorted signals. The lag estimate omits buffering and transport. RNNoise receives PCM16-scale floats in 480-sample blocks, AutoMix normalized floats in 480-sample blocks, GTCRN 768-sample normalized blocks with internal conversion to 16 kHz. No VAD gating or normalization after denoising.

RTF is processing wall time divided by eight seconds, including JS conversions, excluding model download, module initialization and scoring. One cold pass on a busy Debian 13 cloud CPU with concurrent jobs makes timing noisy, including the inversion between WebKit GTCRN runs. These are feasibility checks only. The same quality numbers were observed to three decimal places in [Chromium 141](https://github.com/hydra-mesh/audio-fusion/blob/176fd4a734e331d3bea0de1f1dc5c5c89a7c3a6d/experiments/chromium.json), [WebKit 26](https://github.com/hydra-mesh/audio-fusion/blob/176fd4a734e331d3bea0de1f1dc5c5c89a7c3a6d/experiments/webkit.json) and [Firefox 142](https://github.com/hydra-mesh/audio-fusion/blob/176fd4a734e331d3bea0de1f1dc5c5c89a7c3a6d/experiments/firefox.json).

All four neural passes in Firefox missed real time on this loaded host. In table order, Firefox real-time factors were 0.001, 0.020, 1.489, 2.239, 4.075 and 10.651. This is a practical reason to avoid a mandatory neural stage. Retest on an idle device, including initialization and sustained processing, before drawing any browser ranking.

## Provenance and redistribution

Only original harness code, metrics and a dependency lock are checked in. No clone, audio fixture, model, WASM or test software is shipped. Preserve the following notices before any separate redistribution.

- [AutoMix 0.3.1](https://github.com/cj-vana/automix/tree/1076d794faeaaac3dcbf793775d5a7c6d73a00c6/rust/automix-dsp), MIT, 2025 AutoMix Contributors. Retain the copyright and permission notice.
- [@sapphi-red/gtcrn-wasm 0.0.3](https://github.com/sapphi-red/gtcrn-wasm/tree/24662ff13f184b96edf91f1568e186341a8ac988), MIT, 2026 sapphi-red. The package attributes the compiled model to GTCRN (MIT, 2024 Rong Xiaobin). Its dist/index.js carries the model notice and pffft FFTPACK/UCAR attribution, conditions and disclaimer. Preserve these even when minifying or splitting assets.
- [@shiguredo/rnnoise-wasm 2025.1.5](https://github.com/shiguredo/rnnoise-wasm/tree/318dfdecdc2ddf3b33fe01a89ed8273ba0374ddc), Apache-2.0 wrapper. Its build script specifies Emscripten 4.0.8 and [RNNoise](https://github.com/xiph/rnnoise/tree/70f1d256acd4b34a572f999a05c87bf00b67730d) with BSD-style COPYING and model_version 0a8755f8e2d834eff6a54714ecc7d75f9932e845df35f8b59bc52a7cfe6e8b37. Retain wrapper license, applicable notices and native copyright, conditions and disclaimer. Separate weight rights and correspondence of the distributed binary to the build script were not independently verified. Do not treat this as model redistribution clearance.
- eSpeak NG (GPL-3.0-or-later) and FFmpeg are external tools. The sentences are original. The [lockfile](../experiments/package-lock.json) pins test-only npm artifacts by integrity.

## Scope of the screening

The following are design exclusions or untested alternatives, with no speed or quality ranking. The archived [assignment](https://github.com/hydra-mesh/audio-fusion/blob/176fd4a734e331d3bea0de1f1dc5c5c89a7c3a6d/docs/ORIGINAL-ASSIGNMENT.md) links to each upstream project.

- AudioWorklet and transferable buffers work without isolation. A SharedArrayBuffer ring such as ringbuf.js would need an isolation strategy. SEPIA and a second capture framework were not necessary to exercise this path.
- IRCam sync could supply coarse clock mapping. It cannot alone measure ADC skew. Synaudio, GCC-PHAT and offline CHiME alignment need shared content to estimate meaningful delay. No moving-source acoustic correction or SyncRecord calibration was validated. A proper quality comparison against libsamplerate-js and SpeexDSP remains open, especially for alias rejection.
- BeamformIt and ODAS rely on steering or geometry assumptions outside this experiment. DANSE and TAC merit investigation if spatial information becomes available. Their changing-array browser performance remains unmeasured.
- Direct PCM wrappers let us control frame size and test placement without web-noise-suppressor graph changes. No comparative results for Speex suppression, DeepFilterNet, FluidVad, browser-native processing or stacked processing. Hard speech gating risks dropping quiet overlap.
- This synthetic run includes no LibriWASN, CHiME-6, AMI or DiPCo recordings. Access, redistribution terms and device grouping still need review before a corpus study. A held-out room with real distant pickup is essential before choosing a neural default.
