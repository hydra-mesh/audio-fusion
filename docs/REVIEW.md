# Library review

**Speech recognition remains experimental.** See [exact words by speaker](OVERLAP.md) for the controls, two overlap conditions, transcripts and limits. Keep separate channels when losing quiet words matters. This review leaves the gain formulas and the equal default unchanged.

## Baseline and fixes

Started from `0ad3ba1c97972896ebe5b3d9688ebb479e770c5c` on Debian 13 x86-64, Node 24.22.3, TypeScript 5.9.3. Clean installs, strict compilation, site build, five tests and the original constant-level four-hour check passed (peak queue 10, zero endpoint glitches). The original Git install at 9631a51 passed the isolated consumer check. No lint script or lint configuration was present. Check the [API contract](IMPLEMENTATION-NOTES.md) for ownership and timestamp units.

| Reproduction on base | Impact and change | Regression check |
|---|---|---|
| A newer packet with a large timestamp jump and NaN audio, or an old timestamp, flushed queued sound | Validate before reanchoring, reject large backward jumps within a source epoch | Two queued blocks and a valid retry play in order |
| After a queue drained, a stale packet entered the buffer | Keep advancing the source cursor against the mixer clock during gaps | A late packet is dropped and a suspended producer can still resume |
| A JavaScript caller could pass a non-string ID or unknown mode | Reject at the public boundary to avoid ambiguous IDs and silent mode fallback | Invalid setup throws, clean 96 kHz input still plays at maximum latency |
| Cancelling the demo during permission left the context waiting and a late grant could still activate capture | Let capture own the abort listener and release both context and late tracks. The demo passes its per-request controller and guards callbacks by identity | Abort rejects before permission resolves, retry works and repeated stop is safe |

The [timing tests](../diagnostics/README.md) include packet reordering, loss and source replacement while a peer streams continuously. The [browser checks](BROWSERS.md) cover real module loading, synthetic streams, permission failure, worker pressure, room restarts and cleanup. Chromium, Firefox and Playwright WebKit passed on loopback. A blocked main thread or worker can still lose output. A transport must discard packets belonging to a replaced source epoch.

## Sustained replay

On an AMD EPYC 9V74 host with a four-CPU quota, two consecutive [four-hour runs](../diagnostics/README.md#clock-drift-and-endurance) took 21.15 and 21.34 seconds, including waveform verification. The p95 time for submission and pull after ten virtual seconds was 0.036 and 0.037 ms per 20 ms tick. A preliminary run with overlapping fixture setup was excluded from performance results.

Both runs checked all 230,400,000 mono samples across 720,000 pulls. Peak post-pull queue was nine frames per source and final depth eight. Maximum absolute error after warm-up was 1.49 × 10⁻⁸. Final clock estimates were −100 and +100 ppm with zero missing blocks, drops or resets. The old and new fixtures differ, so their times and queue peaks do not measure an optimization.

## Repeat the checks

From the repository root run the following with Node 24.

```sh
npm ci && npm ci --prefix demo
npm run site && git diff --exit-code dist && npm test
sh diagnostics/consumer.sh --pack
sh diagnostics/consumer.sh "$(git rev-parse HEAD)"  # after pushing
node diagnostics/long.mjs 20
```

The consumer installs into a fresh ESM project, runs the first README example for 50 pulls, checks a known sample and module files, and type-checks with strict NodeNext. The README pins the implementation commit. Subsequent commits add review material and checks. See [recognition reproduction](../research/README.md) and [browser setup](BROWSERS.md) for separate dependencies.

**Actions** runs one Ubuntu build on PRs and main pushes. The build checks distribution drift, Node tests, the packed consumer, short replay and runner Chrome. A deliberate failing assertion produced npm test exit 1 locally. The shell propagates failure and the job has no continue-on-error. Only main can publish Pages. Once the workflow is on main, select **Test and deploy → Run workflow → endurance** for the separate long check without deployment. Read the log for the four-hour step in the build job. Hardware checks remain manual.

## Two laptops and two speakers

No physical input device was exposed in the container. Real Safari, laptop audio processing and room acoustics remain unverified. Allow about five minutes and obtain both participants' consent.

1. Serve the reviewed `site/` over HTTPS on a trusted host. Open it on both laptops, one near each speaker, a metre apart. Record browser, OS, distances and mic settings. Use headphones on one laptop. Create a room and share its invitation privately with the other participant. See [network and privacy details](../demo/README.md#live-protocol).
2. Enable each mic alone, then both. Confirm the receiving laptop shows remote RMS and nonzero gain. Have A read “the little dog ran across the garden” normally and B say “please bring coffee before lunch” quietly. Read separately, together and with A entering one second after B. Repeat with the seats swapped.
3. For each pass have the listener write down the words heard on headphones before checking the references. Score A out of seven and B out of five separately. Mark each quiet word heard alone but lost during overlap. Report direct room sound as a possible confound. The demo does no transcription and its JSON contains diagnostics only.
4. Disable one mic for three seconds while the other counts aloud. Its remote row should expire after about 1.6 seconds plus UI refresh, the counting should continue and re-enabling should restore signal without duplicate sources. Export diagnostics, leave both rooms and check both mic indicators go out. Report gaps, stuck queues and missing words alongside the browser versions.
