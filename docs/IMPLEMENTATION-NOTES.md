# Audio Fusion — implementation assignment

Status: research and implementation brief, not a description of a finished library.

## 1. Objective

Build a reusable, browser-first TypeScript/JavaScript library that combines microphones on physically separate devices into one intelligible virtual microphone stream. Its initial application is Hydra, a local D&D note taker, but the library must not depend on Hydra, Whisper, an LLM, or a particular room UI.

People sit around a large table. Each laptop or phone hears nearby people much better than people on the other side. The goal is to preserve **all voices** across the room, including quiet voices and people speaking simultaneously, while reducing background noise, duplicate pickup, echo/comb filtering and clipping. All opted-in microphones continue capturing; contribution weights may adapt. Do not solve this by choosing exactly one active microphone, target speaker isolation, speaker identification, or diarization. Multiple different voices may legitimately contribute at once. The result is one digital audio stream, not an operating-system virtual microphone. Single-stream speech recognition can still struggle with overlapping speech; measure that honestly.

The desired end state is an implemented, tested, documented library plus a public, usable benchmark/demo page on GitHub Pages. **Do not stop after the research report.** Investigate existing libraries, run comparative experiments, choose the best practical combination, implement it, test the actual deliverable, and document the results.

## 2. Constraints and success criteria

- Browser-only operation is mandatory, including CPU-only devices lacking WebGPU. A native executable, local server or browser extension must not be required. Optional acceleration is acceptable only if there is a tested CPU path. Target Chrome, Edge, Firefox, Safari/WebKit and Android/iOS browsers where possible; distinguish headless tests from real OS/browser/device tests.
- Work on independent laptop/phone microphones with no shared hardware clock or known microphone geometry. Support 1–N sources, automatic setup, late joins, disconnections, resumption, sample-rate differences and moving speakers. Never require users to place microphones precisely or perform a daily manual calibration. Treat optional calibration as a measured experiment.
- Streaming, real-time, bounded latency and bounded memory over a multi-hour session. A lost or late channel must not stop all others. Provide a sensible single-source fallback. Maintain an intelligible output when synchronization is uncertain rather than producing damaging artifacts.
- Keep the DSP core independent of networking. Hydra's separate peer-network repository provides WebRTC connectivity; inspect its current API and cooperate with it where available. Do not reimplement a production mesh inside audio-fusion.
- Privacy: explicit mic opt-in; clear capture/stop state; use only volatile audio buffers; no audio persistence, cloud speech service, analytics or remote upload of audio. Release resources on stop and source removal. Only use synthetic or appropriately licensed public test material. Never copy private D&D recordings or session material into the public repo. Browser/OS permission and suspension limitations must be documented. Do not promise screen-off mobile recording.
- Reuse permissively licensed upstream implementation where it works. Record exact versions/commits, runtime and model licenses, notices, build provenance and redistributability. Verify each candidate; links below are hypotheses to test, not mandatory dependencies.
- Deliver a small stable public API, TypeScript declarations, an ESM package usable by ordinary JS/TS web projects, and simple examples. GitHub is the distribution channel; no npm registry credentials or publishing required. Consumers must not need a Rust/C++ native toolchain just to install/import the library.

## 3. Investigate and compare existing technology

Run the smallest meaningful proof first for each promising candidate. Compile and execute in an actual browser if a native core must be ported to WebAssembly. A successful native compile, package README, or mock browser import is not proof of working browser DSP.

### 3.1 Capture and processing infrastructure

| Candidate | Why test it |
| --- | --- |
| [Web Audio API / AudioWorklet](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet) | Low-latency capture, PCM frames, capture clock, processing graphs and live output. Prefer browser standards over an unnecessary framework. |
| [ringbuf.js](https://github.com/padenot/ringbuf.js) | Efficient ring buffers between audio and worker threads. Check SharedArrayBuffer/cross-origin isolation requirements on GitHub Pages; provide a tested transferable-buffer fallback if needed. |
| [SEPIA web audio](https://github.com/SEPIA-Framework/sepia-web-audio) | Existing AudioWorklet/worker processing examples, resampling and VAD components; inspect which pieces can be reused without importing a whole framework. |

Keep expensive DSP off the UI thread and avoid allocations or blocking in the AudioWorklet callback. Compare capture constraints (browser echoCancellation, noiseSuppression, autoGainControl enabled/disabled); actual device or OS preprocessing can differ. Capture channels independently and preserve timing before aggressive preprocessing. Compare 48 kHz versus early downsampling; choose appropriate frame duration, transport encoding, and CPU/bandwidth tradeoffs. Prefer a simple baseline first.

### 3.2 Clock alignment, jitter and resampling

| Candidate | Why test it |
| --- | --- |
| [IRCam sync](https://github.com/ircam-ismm/sync) | Coarse synchronization of monotonic device clocks; assess adapting its transport to the peer network. This does not by itself correct ADC sample-clock drift. |
| [synaudio](https://github.com/eshaz/synaudio) | JS/WASM correlation-based alignment of similar audio; assess short streaming windows, confidence and low-overlap audio. Its stated LGPL license requires careful compatibility review before reuse. |
| [libsamplerate-js](https://github.com/aolsenjazz/libsamplerate-js) | WASM sample-rate conversion. Test streaming operation and whether smoothly varying the ratio works for drift correction. |
| [SpeexDSP](https://gitlab.xiph.org/xiph/speexdsp) / SEPIA | Alternative streaming resampling and potentially useful DSP primitives. Test browser builds, resampling quality and dynamic ratio support. |
| [CHiME-5 synchronization tools](https://github.com/chimechallenge/chime5-synchronisation) | Reference for multi-device recording alignment and clock drift; offline methodology, not necessarily suitable as a direct runtime dependency. |
| [SyncRecord](https://github.com/PadraicMCE/SyncRecord) | Research reference for acoustical calibration; optional only if a calibration experiment adds clear value. |

If existing alignment code is not suitable for real-time operation or licensing, compare a small correlation/GCC-PHAT implementation built on a verified FFT library. Avoid unnecessary reinvention, but do not transplant an entire offline tool to solve a small timing primitive.

Distinguish network arrival jitter, coarse clock offset, independent nominal sample rates and sample-clock drift, and acoustic propagation delay. A source's AudioWorklet frame counter is local, not a shared wall clock. Use per-source sequence/sample indices and a monotonic capture timeline; test clock exchanges and bounded reorder/jitter buffers. Maintain a reference timeline even when its reference peer leaves. Adaptive resampling should prevent buffers growing or draining indefinitely.

Acoustic correlation can help where microphones hear the same signal, but cannot always identify alignment when they hear different speakers. Changing sound-source positions change propagation delays. Do not blindly align all channels to the loudest source or apply unstable whole-channel delays. Use robust confidence, smooth corrections, and a fallback on uncertain estimates. Test long-session drift, false correlations, moving talkers and insufficient common signal. Log timing residual/estimated drift and buffer statistics without storing audio.

### 3.3 Multi-microphone fusion, not speaker selection

| Candidate | Why test it |
| --- | --- |
| [AutoMix / automix-dsp](https://github.com/cj-vana/automix/tree/main/rust/automix-dsp) | Particularly promising Rust automatic gain-sharing DSP core. Inspect on its pinned revision, try a minimal browser WASM binding that does not bring in its native host/plugin. Verify automatic gain/noise-floor/smoothing behavior and measure preservation of quiet and simultaneous voices. Its current native provenance does not prove a browser port works. |
| Simple reference implementations | Fixed single microphone, equal-weight aligned/unaligned summing, soft confidence-aware gain sharing and appropriate normalization. These must be benchmarks even if AutoMix works; keep a reliable fallback. |
| [BeamformIt](https://github.com/xanguera/BeamformIt) | Meeting-audio weighted filter-and-sum/beamforming reference. Investigate licensing and streaming browser feasibility; conventional steering at one source can suppress other voices. |
| [ODAS](https://github.com/introlab/odas) | Optional sound localization/separation research reference; examine assumptions about shared geometry and synchrony. Not a default for distributed laptops. |
| [TI-dMWF / DANSE](https://github.com/p-didier/ti-dmwf_complete) | Research into distributed adaptive multichannel enhancement; investigate if simpler fusion leaves important coverage/quality problems. Research simulations are not a ready-made browser dependency. |
| [TAC](https://github.com/yluo42/TAC) | Optional geometry/number-aware multichannel neural processing reference if practical browser inference exists. Verify assumptions, model licenses and cost. Do not turn the product into a multi-speaker identification or separation pipeline. |

Suggested first comparison: fixed single source versus naive sum versus synchronized sum versus synchronized adaptive-gain mixer. Test whether gain sharing unintentionally attenuates a quiet person on one microphone while a louder person talks elsewhere. A softly bounded gain floor, independent speech confidence and normalization may help; compare against upstream behavior. Consider cross-channel redundancy only when evidence supports it. An improvement for a single talker is not enough if coverage of the room deteriorates.

### 3.4 Noise reduction and speech confidence

| Candidate | Why test it |
| --- | --- |
| [web-noise-suppressor](https://github.com/sapphi-red/web-noise-suppressor) | Existing browser AudioWorklet wrappers for noise reduction; compare its supported algorithms independently rather than stacking them all. |
| [RNNoise](https://github.com/xiph/rnnoise) | Established neural noise reduction, CPU-friendly candidate through a tested WASM wrapper. |
| [GTCRN WASM](https://github.com/sapphi-red/gtcrn-wasm), [GTCRN upstream](https://github.com/YoungJay0612/SE_gtcrn) | Compact neural enhancement candidate; compare CPU cost and quiet-voice/overlap preservation. |
| SpeexDSP | Lightweight conventional noise reduction reference. |
| [DeepFilterNet](https://github.com/Rikorose/DeepFilterNet), [possible browser port](https://github.com/kdrkdrkdr/DeepFilterNet3.c.wasm) | Optional higher-quality candidate; verify the port and weights actually run in the target browsers. |
| [FluidVad](https://github.com/FluidInference/FluidVad), browser/Speex/WebRTC VAD alternatives | Potential speech-confidence sidechain for weighting. Do not equate VAD with speaker identification or use it to cut quiet speech out of the result. |

Compare browser-native processing with no library and with each suitable algorithm. Compare enhancement before fusion versus after fusion; keep sufficiently unmodified audio available in volatile buffers for synchronization if needed. Preserve non-loud or overlapping speech; a reduction in RMS/noise alone is not success. Evaluate transient dice, keyboard, fan, chair and other table noises, reverberation and overlapping speech. Do not silently drop uncertain speech, stack incompatible noise suppressors, or use a hard speech gate as the primary mixer.

## 4. Practical experiment and datasets

Use reproducible public or synthetic test inputs, with readable attribution and instructions for obtaining them. Avoid committing huge audio datasets; include small permitted fixtures or deterministically generate them. Use a held-out test subset, record exact sample IDs and conditions, and avoid tuning only on the benchmark.

- [LibriWASN](https://zenodo.org/records/7960972): primary candidate, independently clocked devices in a meeting-like setting, multiple microphones/positions and overlapping speech. Inspect dataset terms and annotation format; use small subsets of several device microphones to approximate Hydra. Do not assume array channels are independently clocked if they belong to the same hardware.
- [CHiME-6](https://www.chimechallenge.org/challenges/chime6/overview): natural multi-speaker dinner conversation with distributed devices, speech overlap and real background sounds. Verify available access and licensing before download/redistribution; use an accessible alternative if blocked.
- [AMI Meeting Corpus](https://groups.inf.ed.ac.uk/ami/download/), [DiPCo](https://arxiv.org/abs/1909.13447): supplementary meeting/conversation data candidates depending on access, annotations and license.
- Deterministic fixtures: generate multiple known speech sources (permitted open speech or locally synthesized speech), varied acoustic paths, gain, delay, reverberation, local background noise, simultaneous speakers, sampling-rate mismatch, positive/negative drift, jitter, out-of-order frames, losses, late joins, device disconnections/reconnections and a long-session clock simulation. Include one source only and noise-only cases. Test changing speaker positions.
- No CRD3 text dataset as an audio benchmark. No private D&D sessions or raw microphone recordings in this public repository.

Measurements on the same fixtures, sample rates and test conditions:
1. Each individual microphone, best fixed single microphone (including an oracle best fixed mic for reference only), naive sum, clock-aligned sum, adaptive fusion, and combinations with candidate denoisers. Compare promising advanced methods only when they address a demonstrated failure of the simpler path.
2. Speech recognition as a downstream quality measure using the same Whisper checkpoint, decoding settings and normalization for all methods; an offline Python/native benchmark harness is acceptable, not a production browser dependency. Use WER, word deletion/duplication, coverage by position/speaker and results on quiet voices and overlap. Score known non-overlap regions per source, and clearly describe overlap-aware reference scoring; a mono output has no speaker labels, so do not claim diarized WER. Record speech-only/noise-only behavior and potential hallucinations. If clean speech stems exist, use appropriate objective quality measures as supplemental evidence, not the sole decision criterion.
3. Audio continuity, clipping, duplicated acoustical pickup/comb artifacts, residual synchronization error (where ground truth exists), drift estimates, sample counts, underruns, recovery, bounded jitter-buffer occupancy.
4. Real-time factor, frame-processing p50/p95, end-to-end delay, resource estimates/observations and payload bandwidth. Check whether sustained streaming meets real-time with headroom on CPU-only hardware. Report actual units, capabilities and measured limits. Do not present browser JS heap as total device RAM or round-trip latency as exact one-way latency.
5. Sustained tests and accelerated simulations of multi-hour drift (target four-hour simulated session and a feasible sustained real-time run), changing network conditions, peer restarts and memory/queue plateau. Configurable latency budget; target intelligible real-time streaming with bounded buffers, explain tradeoffs (a provisional 1–2 s maximum fusion latency in ordinary conditions is a reasonable starting target, not a claim).

Select the best implementation using coverage of all voices and intelligibility first, then reliability, compatibility, latency, CPU/memory, dependency and maintenance cost. Quantify tradeoffs. Do not declare a winner from a README or model benchmark on unrelated data. If a candidate cannot compile/run in the browser or cannot preserve multiple voices, reject it with evidence. Choose one supported path plus justified fallbacks; no collection of half-integrated engines. If the proposed approach fails requirements, report results and implement the strongest usable fallback while identifying the gap explicitly.

## 5. Library architecture

Suggested shape (not fixed API; adapt to actual findings, then document final signatures):

- Separate capture adapter for MediaStream / AudioWorklet and source framing.
- A transport-agnostic fusion engine taking timestamped, sequenced PCM frames, with explicit source lifecycle. Support feeding prerecorded/synthetic frames without WebRTC or mic permission.
- A timing layer (clock mapping, bounded jitter/reorder, drift correction/resampling) and selected processing pipeline. Do not bake WebRTC or a particular denoiser into the core interface.
- A small public API such as createAudioFusion(options), addSource(id, format), pushFrame(frame), removeSource(id), onAudioFrame(callback), getStats(), stop()/dispose(). A convenience capture helper and output MediaStream adapter may be useful; keep them optional. Define capture time units, sample rate, sample-index semantics, sequence, channel count, restart epoch, output format and backpressure precisely. Avoid excessive copies of audio buffers.
- Output continuous mono PCM suitable for Whisper (16 kHz by default or configurable, with clear conversion boundary), including correctly timed frames. It should integrate without requiring Whisper itself. Document how to consume Float32/Int16 frames and optionally Web Audio output. No automatic loudspeaker playback.
- Provide transparent status/metrics (sources, gain contributions, clock confidence, dropped/late frames, buffer occupancy, processing times). Expose meaningful events and errors, not an API for every internal knob.
- Check [peer-network](https://github.com/hydra-mesh/peer-network) and [device-profiler](https://github.com/hydra-mesh/device-profiler) as they evolve. Reuse the peer-network public API for cross-device audio in the demo/integration adapter if ready. Prefer shared timestamp/frame conventions and avoid coupling to internal implementation. If unavailable, make the core and its tests independent; a minimal explicitly demo-only WebRTC/Trystero test harness is acceptable to prove actual cross-device streaming, but do not ship a second production networking layer. Explain any unresolved interoperability assumptions. Device profiling is optional integration, not required for audio to work.
- Keep model/worker/WASM loading self-contained and compatible with ordinary bundlers and subpath hosting. If native source needs compilation, pin reproducible builds and ship necessary browser-ready artifacts with appropriate licensing; clean consumers should not have to install Cargo/LLVM/Emscripten. Avoid Node-only modules in browser bundles.

Hydra can later schedule the fusion workload and relocate it. This library must make it possible to start a new mixer and reattach sources; do not implement Hydra's orchestration or durable sessions here.

## 6. Public benchmark and demo (GitHub Pages is a deliverable)

Implement a static page at the project site, expected URL:
https://hydra-mesh.github.io/audio-fusion/

It must be easy to open this page on multiple laptops/phones without installing anything. Use the actual library build, not a separate mocked DSP implementation. Provide both:
- **Local benchmark**: one-click deterministic synthetic fixtures with two or more simulated microphones, drift/jitter/loss/noise scenarios, baseline A/B versus the chosen fusion path, timing/quality/resource metrics where genuinely available. Let users test without supplying mic or downloading Whisper. Include listening A/B of permitted synthetic/public fixtures and explain what the results mean. No fake WER if no actual recognizer ran.
- **Live multi-device test**: join the same room, explicitly enable each device's microphone, show connected sources and their signal/contribution, and consume the fused stream on a chosen mixer/listener. Use peer-network as above or an isolated demo transport if its API is not ready. Show when awaiting permissions, signaling, reconnecting or receiving packets; show source clock/jitter health and end-to-end statistics where measurable. Enable optional local output playback only via deliberate interaction with headphones/feedback warning. Include stop/leave controls and clear volatile buffers. Local mic capture and room streaming should work without extra installs, WebGPU, or a user-hosted backend; if a demo transport requires signaling, document precisely what service is used and what leaves the LAN. Do not claim offline operation without testing.
- Show a compact browser compatibility summary and actual benchmark results; report unsupported capabilities and fallbacks explicitly. A privacy-safe JSON results export (no audio, transcript, room secrets or personal identifiers) enables reporting results from real devices. No recording/download of microphone audio by default.
- Build/deploy via GitHub Actions to GitHub Pages, with pinned compatible actions, minimal permissions, correct static base path, no secret keys embedded, and proper worker/WASM URLs. Include required Pages configuration. Verify the deployed HTTPS URL and at least one smoke test of the actual assets/benchmark; test cross-origin-isolation assumptions on the deployed site. If authorization or repository settings prevent activation, deliver the workflow and give precise remaining settings/action, distinguish deployment from build success.

## 7. Tests and verification

- Unit tests for alignment/resampling, sample/sequence timeline, normalization, mixing, clipping, buffers, source lifecycle, loss/reorder/drift and stop; include deterministic multiple-source tests proving two simultaneous distinct voices are not simply reduced to one.
- Browser integration tests on Chromium, Firefox, and WebKit using real library execution, actual audio/worker/WASM initialization, synthetic/virtual audio inputs and output assertions. Where possible test multiple headless browser contexts with a real WebRTC exchange and backend-free fusion. Test transport failures, rejoin, different rates and mono output, not merely a connected socket.
- CPU-only execution with WebGPU absent, and without SharedArrayBuffer when the page cannot use it, are important. Test real browser versions/platforms where accessible. Use CI runners for Windows/Linux/macOS if feasible; Playwright WebKit is not a substitute for real Safari/iOS, and containers do not prove physical microphone performance. Clearly mark untested hardware. Include manual instructions for Sander's real laptops/phones and a realistic table test involving all voices and overlap.
- Test production bundle and a clean consumer project installed from the GitHub repository (or verified committed revision), using both TypeScript and JavaScript imports. Run build, type-check, tests, and CI. Do not consider the work finished because a native prototype or local demo compiles.
- Keep runtime lightweight; report benchmark results honestly, include exact env/browser, upstream revisions, dataset subset, configuration, commands, limitations and failures.

## 8. Deliverables and documentation cleanup

1. Reproducible research experiments and measured comparisons, with candidate rejection reasons in docs/BENCHMARK-REPORT.md (or equivalent).
2. A completed browser-compatible audio-fusion library, source code, tests, built/published-in-repository assets as needed, dependency notices and license suitable for the chosen dependencies. Do not add a license without checking compatibility with reused code and model weights.
3. Working GitHub Pages benchmark/demo plus deployment workflow.
4. A polished README documenting the **actual** implementation, installation directly from GitHub (e.g. npm install github:hydra-mesh/audio-fusion, no npm registry publishing), short copy-paste JS/TS usage, timestamp/PCM contract, API, compatibility, demo link, design rationale, limitations, and developer/test instructions. Include reproducible pinned install instructions once a real revision or release exists.
5. Rewrite this implementation brief after selection: retain the original investigation history in the benchmark report or archived research notes, and replace instructions/speculation with accurate technical documentation about the implementation that was actually chosen. Clearly mark unsupported modes instead of leaving future candidates presented as current dependencies.
6. Commit changes in the repository and report test results, deployment status, remaining limitations, and recommended next real-device experiments. Do not claim successful deployment or browser compatibility without verifying it.

Use autonomy: run the feasibility experiments in parallel if useful, choose the smallest proven combination of existing components, iterate on failures, and carry the implementation through to a usable result. Prioritize automatic, high-quality capture of the whole table over any particular upstream technology.
