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

## Speech stress and recovery

After the [build](../README.md#develop), run from the project root.
The expanded Actions dispatch option runs these cases in addition to
the four-hour original mixer check. The default CI path runs a 20 s
speech replay and shorter mutation loops.

```sh
node diagnostics/speech-long.mjs 3600 separated
node diagnostics/speech-long.mjs 3600 mixed
SPEECH_STEPS=15000 FUZZ_ROUNDS=10000 npm test
```

The two local replays used the same four synthetic inputs at 48, 44.1,
16 and 16 kHz, with source periods of 20.002, 19.998, 20 and 20 ms.
The one-second phases rotate between A, both, B and silence. The second
source leaves for two seconds every 20 seconds. Require a finite 320-sample
block per channel on the correct clock, no focus on a removed microphone,
expected speech and overlap during a known active phase and post-pull
depth at most 12. Each run checks 180,000 ticks including warm-up.

| Driver | Virtual hours | Wall seconds | p95 / max ms | Peak queue | Rejoins | Two-channel ticks |
|---|---:|---:|---:|---:|---:|---:|
| Separated | 1 | 60.93 | 0.564 / 76.42 | 9 | 180 | 61,344 |
| Mixed | 1 | 52.29 | 0.427 / 33.07 | 9 | 180 | 0 |

Sequential Node 24.22.3 replays on Debian 13, AMD EPYC 9V74, four CPU
quota. Times cover packet construction and enqueue, membership changes and
pull after ten virtual seconds. Wall time includes verification. The largest
pauses exceeded the 20 ms deadline. Virtual replay checks bounded public
buffers, not heap stability, live latency or battery life. The timing runs
preceded the final worker watchdog and wider jitter tolerance. They use
the synchronous API and exact ticks.

The expanded Node suite passed 28 tests including 300,000 mutated packet
steps, 80,000 two-channel reference blocks and 30,000 speech ticks with
four sources, extreme amplitudes, malformed frames, duplicate packets,
loss, resets and removal. At 667ec0d a departing peer erased a healthy
hop and jitter of just 0.25 ms could repeatedly reset analysis. Regression
checks now cover both modes with alternating offsets up to 4 ms.

Run `node diagnostics/faults.mjs` as described above. Chromium 141,
Firefox 142 and Playwright WebKit 26 each passed 56 checks after the
speech additions. The page hides GPU, WebAssembly and shared-buffer APIs.
It removes the Worker constructor, blocks construction, injects a runtime
error, simulates a corrupt output and stalls a worker. For each failure
the public speech driver must notify once, process two fresh tones into
simultaneous channels and release its timer on stop. Both normal and
fallback processing run on CPU. See [recovery limits](../docs/SPEECH.md#recovery).

## Separation and recovery recheck at 2eaad08

The expanded fuzz commands above passed all 33 tests. Three phase offsets
in the two-tone bleed regression left about 0.014 amplitude at 700 Hz
in A on d84f0a6. The current build requires less than 0.001 while keeping
the 300 Hz component above 0.23. The transition tests also reproduce
300 ms of lost third-seat speech and a missing synthesis tail on the
previous build. They now require signal at each relevant timestamp.

A one-hour virtual replay with four sources in separated mode completed
180,000 ticks including 61,344 split ticks and 180 rejoins. Maximum
reported queue depth was 9. On Node 24.22.3 with AMD EPYC 9V74, the run
took 93.95 s, with 0.734 ms p95 and 94.82 ms maximum tick duration.
Other tests ran concurrently. The largest stall exceeded a 20 ms budget.
See [browser recovery and the CPU contention failure](../docs/BROWSERS.md#speech-worker-failure-and-recovery)
for wall-clock tests, including 94 fault checks per browser.
