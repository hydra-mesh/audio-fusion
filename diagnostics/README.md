# Timing checks

Run from the repository root with Node 24 after `npm ci && npm run build`.
All checks drive the [public mixer](../docs/IMPLEMENTATION-NOTES.md) in `dist`.
Failures exit nonzero. Browser, device and installation instructions are in
[Verification](../docs/VERIFICATION.md).

## Interruptions

`node --test tests/timing.test.js` covers the following cases in `npm test`.

| Input | Pass condition |
|---|---|
| Two good frames followed by a newer sequence with NaN PCM at 6000 ms or a timestamp of −1000 ms, then a valid retry | One drop, no reset, all three valid frames play in order |
| One second without audio after frame zero, then a late frame and a producer resuming at 1020 ms | 50 silent blocks, stale packet discarded without buffering, one reset and immediate signal at the resumed position |
| 48 kHz ramp alongside a reordered 16 kHz peer missing frame 2, removed with frame 4 queued and re-added at 44.1 kHz with sequence zero | All 32,000 output samples match the predicted ramp or equal mix to within 0.000001, including gaps and the first block after reconnect |

## Clock drift and endurance

```sh
node diagnostics/long.mjs 20   # short check, duration in virtual seconds
node diagnostics/long.mjs      # four hours
node diagnostics/long.mjs      # repeat in a fresh process
```

Two synthetic 16 kHz microphones have independent periods of 19.998 and
20.002 ms (−100 and +100 ppm). Each packet arrives when complete. The default
equal mixer pulls every 20 ms with 160 ms latency. Distinct triangle waves
with 256- and 512-sample periods expose a missing channel or a sample slip
that a constant level could hide. Their corners fall on integer samples.
The reference evaluates each wave at its true fractional start position
and advances by one sample within each block, matching the mixer's
blockwise clock correction.

**Pass conditions** apply to every pull. Require 320 Float32 samples, a
maximum absolute error of 0.012 during the first ten seconds of clock
acquisition and below 0.00001 thereafter, and at most 12 buffered frames per
source after each pull. Require zero missing blocks, drops or resets, final
period estimates within 0.01 ppm and no sources after stop.

**Reading the log**. `p95Ms` measures packet submission plus pull per tick
with `performance.now()` after the ten-second warm-up. `wallSeconds` includes
warm-up, stats and waveform checks. Divide virtual seconds by wall seconds
for replay speed. Run sequentially without competing benchmarks.
`peakQueue` counts public buffered blocks, including retained history.
It does not measure heap use, device latency, worker scheduling or battery
life. Timestamps are ideal and the endurance run has no network loss.
