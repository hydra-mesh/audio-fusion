# Browser integration review

Run these checks against the local [demo build](../demo/README.md). On a supported Linux host install the browser dependencies and provide a working audio sink. No microphone permission is needed for the synthetic checks.

```sh
npm ci && npm ci --prefix demo && npm run site
npx playwright install --with-deps chromium firefox webkit
python3 -m http.server 3081 --bind 127.0.0.1 -d site
```

In a second terminal run each command from the project root. A failed check exits nonzero. Use a longer duration in seconds for the stream check when testing a real-time host.

```sh
node diagnostics/smoke.mjs
node diagnostics/media.mjs
node diagnostics/stream.mjs 5
```

## Results

Debian 13 x86-64, Node 24.22.3, Playwright 1.56.1 headless, local HTTP loopback. Used locally extracted Linux dependencies and a WebKit launcher preserving LD_LIBRARY_PATH. Firefox stalled at AudioContext.resume without an audio server (5 s, suspended at time zero). All three engines passed with PulseAudio 17 and a null sink available. WebKit here is Playwright WebKit. Safari and physical devices were unavailable.

- **Smoke** ran the benchmark worker, checked three JSON results and exercised playback controls. A frame for a removed source raised an asynchronous error. Re-adding that source in the same worker recovered 0.25 from cloned 48 kHz input after the caller cleared its buffer. The synchronous burst accepted 128 frames, rejected the 129th and rejected a push after stop.
- **Media** observed a 128-sample oscillator worklet block at 44.1 kHz and delivered a checked binary payload between two browser contexts over WebRTC.
- **Room** passed the [loopback test](../demo/README.md#loopback-check) twice per engine in one session, including stop, remote expiry, restart, monitor toggle and leave. Remote RMS was 0.088 on Chromium's fake device and 0.705 on the Firefox and WebKit oscillator streams. Observed gain was 1 and reported send drops were zero at both snapshots. Transport loss and audible quality were unmeasured.

### Capture and recovery

At 0ad3ba1 the API had no cancellation handle before permission resolved. With Chromium, passing a signal, aborting during the simulated request and granting permission 100 ms later resolved capture with a live track. The caller could only release it afterwards. The optional signal now lets the demo release the context on cancellation. The browser may still show its permission dialog. If a stream arrives afterwards its tracks are stopped.

The **stream** check rejects a simulated denial, aborts a pending request, waits for rejection before granting it and retries with a fresh oscillator MediaStream in the same page. It uses the shipped worklet and module worker at 300 ms latency. Both late and active tracks ended. During retry and a 200 ms post-stop observation there were zero stale callbacks. Every output had 320 finite samples within ±1 and start times advanced 20 ms without gaps, corresponding to 16 kHz mono. Each run required over 20 signal blocks per second on average (absolute sample above 0.05) and a reported queue between 1 and 128 at peak.

| Engine | Input / output / signal blocks over 5 s | Peak reported queue | Last missing / dropped / resets |
|---|---:|---:|---:|
| Chromium 141.0.7390.37 | 249 / 250 / 234 | 15 | 14 / 0 / 0 |
| Firefox 142.0.1 | 248 / 254 / 233 | 16 | 14 / 0 / 0 |
| WebKit 26.0 | 250 / 250 / 234 | 18 | 14 / 0 / 0 |

The worker starts before capture finishes setup. Missing counts include startup and partial blocks. Stats arrive about twice a second and can miss transient peaks. A continuous callback clock can carry silence. WebKit's final period estimate approached −1000 ppm, the estimator limit. This short synthetic check cannot separate device drift from scheduling jitter or establish long-session reliability. See the [clock and endurance checks](../diagnostics/README.md) for controlled drift.

## Speech worker failure and recovery

With the server running, use `node diagnostics/faults.mjs` for failure injection and
`node diagnostics/browser-load.mjs 10` for a real worker shutdown. An optional URL
follows the duration in the load command. It runs each browser sequentially and
prints one JSON report per engine. Keep the page in the foreground.

**Failure injection.** All 94 checks passed in each engine, including corrupt worker outputs.
Before validation, Chromium delivered out-of-range PCM from the basic worker,
a null stats row, a sparse speech channel list and reversed focus IDs.
The speech worker also kept running after reporting a queue of 129.
Both drivers now check normalized finite audio and complete stats snapshots
before invoking callbacks. Speech blocks require ordered, distinct focus
IDs for a split and strictly increasing timestamps. Pending results may
still mention a recently removed microphone because messages cross threads.
The basic driver stops on malformed output. The speech driver switches
to local processing.

At d84f0a6 Chromium accepted a simulated worker block
timestamped 10¹² ms, which could postpone fallback until that clock time.
An exception while acknowledging output also terminated delivery without
switching drivers. The speech driver now rejects timestamps more than
100 ms ahead of the page clock and treats a failed acknowledgement as a
transport failure. Both probes require one warning, worker termination,
fresh separated signal without re-registering sources, and no callbacks
after stop. A separate 700 ms UI stall exercises a real worker. The watchdog
allows queued messages to run when the page resumes. Ordered delivery must
resume without switching drivers. Audio can still be lost during the stall.

**Real worker shutdown.** Four sources at 48, 44.1, 16 and 16 kHz send
20 ms packets with different mixtures of 300 and 700 Hz tones. After four
seconds, terminate the browser's worker directly without an error event.
Continue streaming for six seconds on the same handle. Require one fallback
warning, exactly one output timestamp gap, signal back within 1.5 s, and
more than 25 two-channel signal blocks in each phase. Check finite 320-sample
buffers within ±1, queues of at most 128 blocks and no callbacks for 250 ms
after stop. A channel counts as signal if its peak exceeds 0.03. Stationary
tones may attenuate with prolonged exposure. This measures recovery,
not speech recognition.

One ten-second run per build and engine, with startup included. Baseline
d84f0a6 and 2eaad08 used the same fixture. Durations start at
termination. Detection ends at the fallback notification and signal ends at
the first callback above threshold on every returned channel.

| Browser | Detection ms before → after | Signal ms before → after | Rejected packets before → after | Peak reported queue after |
|---|---:|---:|---:|---:|
| Chromium 141 | 2233 → 582 | 2399 → 751 | 320 → 0 | 8 |
| Firefox 142 | 1985 → 497 | 2156 → 660 | 272 → 0 | 9 |
| WebKit 26 | 2237 → 520 | 2399 → 665 | 320 → 0 | 8 |

The old driver exceeded the recovery threshold on all three engines.
The updated driver passed. Accepted packets can disappear with the worker.
In-flight buffers are discarded to avoid replay and additional audio retention.
The 2eaad08 build allowed two seconds for startup and 500 ms thereafter.
It polled every 100 ms and granted unlimited grace for delays above 200 ms.
The replacement runs DSP on the UI thread, so verify headroom on target devices.

### CPU contention

One five-second Chromium run of `diagnostics/stream.mjs` failed the
zero-gap check while the machine was also decoding speech and running
CPU stress tests. Capture delivered 212 packets and the original mixer
delivered 246 callbacks, with one timestamp jump and two input resets.
The original probe counted jumps only. It now also reports skipped
milliseconds. The worker catches up for up to 200 ms and limits
unacknowledged blocks to ten. Either limit can cause gaps. The cause
of that specific jump was undetermined. Keep the 20 ms timestamp
check in consumers and flag missing time in the session log.

On build 2eaad08, a ten-second repeat of the synthetic
stream check delivered 500 callbacks in each engine with zero jumps,
zero skipped milliseconds and no callbacks after stop. Peak reported
queues were 15, 16 and 18 respectively. Input counts were 462, 496
and 500. The drift estimator approached its limit in all three engines.
A regular output clock does not prove complete capture.


### Watchdog under combined failures

Repeat with `node diagnostics/browser-load.mjs 8` on 4ece17a and the
6daa4dc. This shorter replay kills the worker after 3.2 s. The
configured playout delay is 160 ms plus 20 ms of analysis. A 220 ms
timeout once started and 50 ms polling leave time to refill. The
startup allowance stays at two seconds. First signal includes buffering.
Each engine passed the 94 existing fault checks on the revised driver.

| Engine | Detection ms before → after | First signal ms before → after |
|---|---:|---:|
| Chromium 141 | 582 → 247 | 753 → 441 |
| Firefox 142 | 498 → 203 | 664 → 395 |
| WebKit 26 | 593 → 261 | 761 → 441 |

One trial per engine and build on Linux, headless Playwright 1.56.1,
with browser affinity restricted to one logical CPU. Other workloads
shared the machine. All six trials had one timestamp gap and no rejected
submissions. The sub-500 ms results on the revised driver describe
foreground measurements. Higher latency settings, UI stalls, scheduler
delays or slow devices can exceed the target. A slow worker can trigger
fallback even if it would otherwise recover.

Run `node diagnostics/browser-recovery.mjs` with the same server.
Optional arguments are the site URL and engine name. This separate
test uses two 16 kHz tones and a real worker on a disposable page.
Hide WebAssembly, shared memory, WebGPU and capture APIs in the page
and check that capture fails with NotSupportedError. Keep injecting
frames through the public speech API. Block the UI for eight bursts
of 30 ms, then 250, 300, 350, 400 and 700 ms with brief yields. The
healthy worker must resume without a fallback warning. Terminate it
silently and immediately freeze the UI for 650 ms. Require exactly one
warning, signal back within two seconds of the kill, 25 simultaneous
signal blocks afterwards, bounded queues, ordered valid output, and no
callbacks after stop.

One variant forces watchdog polling to 240 ms while keeping audio
scheduling unchanged. This isolates a timer effect. On 4ece17a,
Chromium logged 27 polls in total and never recovered in the observation
period. Every delayed poll deferred the timeout. The revised watchdog
permits one extra turn after a delayed poll and requires another valid
block to renew it. A suspended page still needs to resume executing.

| Engine | Signal ms, normal polling | Signal ms, forced 240 ms polling |
|---|---:|---:|
| Chromium | 1032 | 1071 |
| Firefox | 897 | 1081 |
| WebKit | 907 | 1075 |

All six runs resumed with the healthy worker after repeated stalls
without switching prematurely. The times above include the final
650 ms freeze after termination. Each run then switched once, had at
least 25 fresh split blocks, observed a queue peak of 5–8, and stopped
without late callbacks. Six or seven timestamp discontinuities across
the entire scenario reflect deliberate stalls and failover. Preserve
those gaps in the session timeline.

### Capture timestamps during a 700 ms UI stall

Run `node diagnostics/capture-stall.mjs` against a built site as above.
The test uses a real AudioWorklet with an oscillator in place of a physical
microphone. After at least 50 packets the page blocks for 700 ms. It checks
capture times, sequence gaps and restored signal for a further 1.5 s.

On 4ece17a each engine delivered one backwards time step. Chromium,
Firefox and WebKit delivered 4, 4 and 47 packets respectively more than
20 ms in the future. A first fix using render time alone still failed
when WebKit caught up in bursts. The final estimator also checks for a
sustained clock jump. Across two trials per engine it emitted zero
backwards or future timestamps, with no error callbacks. Each trial
still lost 27–29 packets because the worklet owns eight buffers.
The regression in tests/capture-clock.test.js covers queued messages,
bursty device catch-up, actual clock suspension and clock corruption.

A separate overloaded ten-second stream probe with concurrent decoding
and endurance work missed 254 ms in Chromium and 60 ms in Firefox. WebKit
lost 20 ms during another concurrent browser run. The strict zero-gap
check failed on those runs. Output callbacks can be skipped under pressure
even with corrected capture timestamps.

The final isolated ten-second repeat passed in all three engines with
zero jumps, no capture resets and 500, 503 and 500 callbacks respectively.
That does not invalidate failures under concurrent stress.

## Bounded replay on worker failure

Run `node diagnostics/browser-load.mjs 10 http://127.0.0.1:3081/ hybrid`
against a built site. Four microphones send simultaneous tones. Terminate
the worker after four seconds and keep feeding the same handle. The first
eight-second trial of the new filter with the old fallback recorded one
timestamp gap each in Chromium and Firefox, two in WebKit. First audible
signal returned after 466, 420 and 546 ms respectively. The WebKit gap
assertion failed. The revised driver mirrors a bounded input window and
[rebuilds the pending hop](SPEECH.md#recovery). The test now requires
zero timestamp gaps in both phases.

| Linux headless | Detect ms | Signal ms | Timestamp gaps | Rejected inputs | Peak queued |
|---|---:|---:|---:|---:|---:|
| Chromium 141 | 265 | 278 | 0 | 0 | 8 |
| Firefox 142 | 304 | 341 | 0 | 0 | 8 |
| WebKit 26 | 329 | 366 | 0 | 0 | 8 |

An intermediate eight-second replay also passed in all three engines
(419, 298, 242 ms). Each final engine passed 94 checks in
`node diagnostics/faults.mjs`, including hybrid fallback without acceleration.
A timestamp can be continuous despite a late callback or altered PCM.

In `node diagnostics/browser-recovery.mjs` the UI itself also stops.
All six combinations of engine and polling cadence recovered, with six
timestamp gaps each and first signal at 806–921 ms. No invalid output,
premature fallback or late callbacks after stop occurred in these runs.
These stalls exceed the replay window. Real background tabs can suspend
much longer. No physical device or mobile OS was tested.
