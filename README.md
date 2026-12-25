# audio-fusion

Browser-first, distributed microphone fusion for intelligible speech capture across multiple devices.

Part of the [Hydra Mesh](https://github.com/hydra-mesh) ecosystem, but designed as a standalone JavaScript/TypeScript library.

## Goal

Several laptops and phones placed around a table form one virtual microphone: capture every participant's voice, including quieter and overlapping speech, while reducing background noise and unnecessary duplicate pickup. All enabled microphones contribute where useful; this is not a single-microphone selector or a speaker diarization system.

The library will handle asynchronous capture clocks, alignment, drift, jitter, adaptive audio fusion and noise reduction, producing a continuous mono PCM stream suitable for transcription. It must run in ordinary browsers, including on CPU-only devices without WebGPU.

## Status

**Research and implementation planned.** No production API or benchmark deployment is claimed yet.

- [Implementation assignment and candidate libraries](docs/IMPLEMENTATION-NOTES.md)
- Planned public benchmark and multi-device microphone demo: https://hydra-mesh.github.io/audio-fusion/
- Networking integration: [hydra-mesh/peer-network](https://github.com/hydra-mesh/peer-network), with a transport-independent DSP core.

The implementation agent should compare existing components experimentally, choose a proven approach, deliver the actual library and tests, deploy the benchmark to GitHub Pages, and rewrite this README with verified installation and API examples. Distribution will be directly through GitHub rather than requiring an npm registry release.
