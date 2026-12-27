# Changelog

## Unreleased

- Added optional `inputGainDb` per microphone and `estimateInputGainDb` for separate calibration recordings. Unconfigured speech paths keep unity input gain. See [word retention and clipping](research/rooms/calibration.md).

- Filter speech input above 16 kHz before downsampling. The [device-rate comparison](research/resampling) measures word errors and additional processing cost. The core mixer keeps its existing converter.
- Limit unconfirmed correlated hybrid pairs to 100 ms of hold, respecting shorter settings. Optimize FFT windowing and lag search. See [overlap measurements](research/rooms#confirming-correlated-pairs).

- Added `resolveSpeechOptions` and optional low cut, overlap hold, hybrid input gain ceiling and hybrid output power limit controls. Existing defaults are unchanged.

- Improved quiet speech detection and allowed 3 dB more headroom in the optional hybrid separator. [Per-speaker results](research/live/tuned.md) and [room tests](research/rooms) document regressions and missed overlaps. Mixed output and default separation are unchanged.

- Reduced false hybrid splits from filtered microphone copies at the start of overlap. This applies to three or more microphones. See the [four-microphone checks](research/detector).
- Added the MIT license for Audio Fusion and its original documentation. External recordings, models, test dependencies and the demo network adapter retain their own terms.
- Added clean builds, distribution and license checks, and downloadable npm packages with SHA-256 checksums in Actions.
- Test the same site in Chromium, Firefox and WebKit before deployment. Benchmarks and diagnostic fixtures remain outside the installable library.
- Removed historical reports and raw logs from the working tree. [The archive](docs/README.md#archive) preserves the original measurements.

## 0.1.0 development baseline

The [development baseline](https://github.com/hydra-mesh/audio-fusion/tree/176fd4a734e331d3bea0de1f1dc5c5c89a7c3a6d) shipped as Git commits. This version number covers multiple revisions. Pin the full commit to reproduce a result.

- Added timestamped mono mixing, microphone capture, clock correction and worker delivery.
- Added mixed and separated speech processing and opt-in hybrid separation. The default separator remains the spatial mask.
- Fixed discontinuities on device changes and added bounded replay during worker recovery.
