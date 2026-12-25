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
