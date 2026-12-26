# Audio Fusion documentation

- [Installation and examples](../README.md) and [room demo](../demo/README.md)
- [Packet timing and API](IMPLEMENTATION-NOTES.md) and [speech processing](SPEECH.md)
- [Table readiness](READINESS.md), [two-laptop check](REVIEW.md#two-laptops-and-two-speakers) and [browser observations](BROWSERS.md)
- [Contributing](../CONTRIBUTING.md), [testing](testing.md), [distribution and rollback](releases.md)
- [Changes](../CHANGELOG.md), [security](../SECURITY.md) and [license](../LICENSE)

## Measurements

Start with [per-speaker recognition](../research/live), [detector tradeoffs](../research/detector), [Dutch tabletop fixtures](../research/tabletop) and [packet memory](../diagnostics/runtime.md). Earlier work includes [mixer controls](OVERLAP.md), [model setup](BENCHMARK-REPORT.md), [browser candidates](CANDIDATES.md) and [timing regressions](../diagnostics/README.md).

## Archive

[Commit 176fd4a](https://github.com/hydra-mesh/audio-fusion/tree/176fd4a734e331d3bea0de1f1dc5c5c89a7c3a6d) preserves the original implementation brief, the first verification report, raw browser candidate exports and long-run logs. Current measurements and their reproduction scripts remain with the corresponding tests.
