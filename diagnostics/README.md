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

## Fault injection and fuzzing

Start with `npm ci && npm run build` on Node 24. The short form runs with
`npm test`. For the expanded run use the following command.

```sh
FUZZ_ROUNDS=10000 npm test
```

- **Packet mutations.** Three fixed seeds (193, 11259375, 4294967295) each drive 10 packets per round across equal, adaptive and arrival-order playback. Sample rates are drawn from the valid 16–96 kHz grid. Cases include malformed fields, short buffers, invalid clocks, nonfinite PCM and extreme finite levels. Each step checks the output against the expected constant, mutates the caller's buffer after submission and checks the public stats. An invalid packet is followed by a valid retry. Failures print the seed, round, packet, mode and rate.
- **Two channels.** Seed 437 generates eight output blocks per round with loss, duplicates, shuffled arrivals and source replacement. The expected average comes from the original surviving samples before duplication and reordering. Every output sample must be within 0.000001. Each batch must drain to at most one retained frame per source without a clock reset.
- **Worklet.** A synthetic render clock drives the shipped processor across a missing channel, pool exhaustion and buffer return. Silence occupies the missing interval and the sequence number advances even when no storage is available.

For browser tests follow [the local server instructions](../docs/BROWSERS.md)
and run `node diagnostics/faults.mjs` in another terminal. Each engine runs
in a fresh page. The first burst uses a real module worker. Other cases
replace browser interfaces in that page to inject missing APIs, failed
startup, malformed messages, callback exceptions, unplug events and
cleanup failures. A final capture must work. Unexpected page errors or
failed checks exit nonzero. Actions runs the short Node suite and the
Chrome fault checks on each main push.

### Findings on 8b1e858 and fixes in 4c91d4a

| Trigger | Previous result | Required result |
|---|---|---|
| Maximum finite Float32 samples at 88.2 kHz | Conversion overflowed and later adaptive blocks stayed NaN | Clip before conversion, then recover a clean 0.25 block |
| Sequence numbers near the safe integer limit | Absolute sample arithmetic lost packet identity | Compute positions relative to the first sequence |
| Arrival order 3, 1, 2 | Naive mode discarded lower numbers | Play all three in arrival order |
| 128 falsy frame payloads | Worker reported errors but never freed the slots | Report each error and deliver the next valid audio |
| Missing input channel mid-block | Samples either side of the gap were joined | Fill the elapsed interval with zeros |
| Bad callbacks, failed worker initialization, processor failure or ended mic | Invalid setup could acquire resources or leave an unusable session running | Reject early or stop and report the terminal error |
| Disconnect throws and context close rejects | Later resources could remain open | Attempt each release and report both failures |

**Observed locally.** Debian 13, Node 24.22.3 and Playwright 1.56.1.
All 20 Node tests passed with 300,000 single-channel steps and 80,000
two-channel blocks. Chromium 141, Firefox 142 and Playwright WebKit 26 each
passed 35 browser checks with zero page errors. The four-hour replay
peaked at nine frames per source and ended at eight with no drops, missing
blocks or resets. The synthetic room test passed two start/stop cycles
per engine. These checks cover controlled inputs and synchronous callbacks.
They cannot ensure that a broken browser actually releases a device if a
native cleanup operation fails. No physical input or Safari was available.

The [paired speech check](../research/README.md) reproduced the committed
32-row TSV exactly, including audio hashes and word matches. The known
quiet-speaker loss in both mono transcripts remains. The arrival-order
comparison in the browser benchmark changed from −8.18 to −7.75 dB after
the reorder fix. Equal and adaptive remained at −5.18 and −4.50 dB.
