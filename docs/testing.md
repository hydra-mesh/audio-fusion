# Testing Audio Fusion

Use the [local setup](../CONTRIBUTING.md#start-locally) with Node 24.
Run the commands below from the repository root in order. The worker tests need an HTTP server on loopback. Keep the same build throughout a run.

| Command | What it checks |
|---|---|
| `npm test` | Clean compile, public API, packet timing, malformed input, recovery and worklet mocks |
| `npm run lint` | Strict TypeScript and publint package validation |
| `npm run test:consumer` | Install the tarball in a fresh project, run the README example, check declarations, license and shipped modules |
| `npm run test:detector` | Exact per-scene counts against [central Dutch and English fixtures](../research/detector) |
| `npm run test:extended` | 300,000 mutated packet steps and 45,000 speech ticks with fixed seeds |
| `npm run site` then `npm run test:browser` | Demo, workers and failure recovery in Chromium, Firefox and WebKit |
| `npm run test:endurance` | Four hours of virtual clock drift and one hour each of mixed, separated and hybrid speech |

## Automation

[Test and deploy](../.github/workflows/pages.yml) runs on pushes to main, pull requests and manual dispatch. Core fails on a changed or untracked distribution file, failed tests or high-severity audit findings. The browser jobs download the same site built by Core. Only pushes to main can publish it after all three engines pass. For long tests choose **Actions → Test and deploy → Run workflow → endurance**. Inspect the endurance job log for per-source counters, memory and elapsed time.

## Interpreting failures

Capture the revision, operating system, browser or Node version, failing command, fixture and seed. Record unexpected gaps before retrying. Reproduce in isolation and then with concurrent CPU load. Check the [timing probes](../diagnostics/README.md) and [browser measurements](BROWSERS.md). Virtual playback checks samples and ordering. It cannot certify wall-clock delivery.

For recognition use the [Whisper comparison](../research/live) and [D&D controls](../research/tabletop) with the pinned model and decoder. For physical hardware run the [two-laptop check](REVIEW.md#two-laptops-and-two-speakers) and [phone follow-up](READINESS.md#next-field-check). Report anonymized counts only.
