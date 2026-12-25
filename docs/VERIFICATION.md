# Verification record

Reconstruction on Debian 13 x86-64, Node 24.22.3, TypeScript 5.9.3 and Playwright 1.56.1 headless Linux. The pinned release candidate is [9631a51](https://github.com/hydra-mesh/audio-fusion/commit/9631a51c69192505fe85dd3eb7ead3d396f23b37). Results below are individual observations under variable concurrent CPU load. No physical input or private audio was used.

## Distribution and production

- `npm run site` compiled the library and built the static demo. Five Node tests passed with `npm test`. CI checks the committed distribution for drift.
- `sh diagnostics/consumer.sh 9631a51c69192505fe85dd3eb7ead3d396f23b37` installed the exact GitHub version in a fresh directory, executed an ESM import and sample assertion, type-checked with strict NodeNext and checked worker/worklet presence. Both README examples also compiled with strict TypeScript. No bundler matrix was attempted.
- [GitHub Actions build and deployment](https://github.com/hydra-mesh/audio-fusion/actions/runs/51839488935) passed. Pages source is GitHub Actions. Earlier run 51839185246 failed installing Playwright dependencies on Ubuntu 26.04, so CI uses preinstalled Chrome. Node 20 action deprecation warnings remain. Publishing used the account’s verified GitHub ID-based noreply format and a fast-forward push.
- `sh diagnostics/assets.sh` returned HTTP 200 and exact byte matches for index.html, style.css, app.js, peer.js, benchmark.js, THIRD-PARTY-NOTICES.md and dist/{index,worker,meter}.js. The runtime has no WASM or model URLs.
- `node diagnostics/smoke.mjs https://hydra-mesh.github.io/audio-fusion/` passed in all three engines. Each loaded the real benchmark worker, ran three modes, invoked playback controls, downloaded and parsed synthetic JSON, imported peer-network and produced 0.25 from the live worker with 48 kHz input. No assessment of speaker sound. Secure context true, crossOriginIsolated false and SharedArrayBuffer unavailable on all three. WebGPU exposed only on Chromium and unused. Firefox initially failed SEC_ERROR_UNKNOWN_ISSUER behind the Cloud proxy. A disposable Firefox profile trusted the environment proxy CA for this test. No TLS bypass.

| Browser | Equal p95 per 20 ms | Equal real-time factor | Quiet projection, naive / equal / adaptive |
|---|---:|---:|---|
| Chromium 141.0.7390.37 | 0.20 ms | 0.0037 | −8.18 / −5.18 / −4.50 dB |
| Firefox 142.0.1 | 1.00 ms | 0.0036 | −8.18 / −5.18 / −4.50 dB |
| WebKit 26.0 | 1.00 ms | 0.0077 | −8.18 / −5.18 / −4.50 dB |

Timers are coarse. The arrival-order baseline also starts before the aligned playout window. The [fixture](../demo/README.md) measures tone projection, not WER. See the [separate Whisper study](BENCHMARK-REPORT.md).

## Clocks and audio devices

Run `npx playwright install --with-deps chromium firefox webkit` on a supported host. In this unprivileged container additional Debian dependencies were extracted locally. The WebKit launcher copy preserved LD_LIBRARY_PATH via WK. Firefox used a PulseAudio 17 null sink and PULSE_SERVER pointing to its private Unix socket. Synthetic input tests need an advancing render clock.

`node diagnostics/media.mjs` uses a clicked AudioContext and two independent contexts negotiating via Playwright, with trickled ICE and a checked binary data channel payload. Firefox without an audio server stalled at resume after 5 s with suspended state and currentTime 0. With the null sink all three worklets reported 128 samples at 44.1 kHz and all three data channels delivered. WebKit also passed without adding the optional libnice plugin path. This isolates WebRTC from capture. The old timeout cannot be uniquely diagnosed without its harness.

`node diagnostics/stream.mjs 30` on localhost used a real oscillator MediaStream in place of getUserMedia and the built capture worklet, worker and stop routine. Run on 243e1e5 with one channel, before the default mode changed. Every synthetic track ended. Signal counts use a 0.05 threshold. The last received periodic stats can precede stop. Missing counts include startup and partial blocks.

| Engine | Input / output / signal blocks | Peak reported queue | Missing | Resets | Last period ppm |
|---|---|---:|---:|---:|---:|
| Chromium | 1452 / 1500 / 1419 | 18 | 56 | 3 | −222 |
| Firefox | 1497 / 1521 / 1483 | 16 | 14 | 0 | +51 |
| WebKit | 1500 / 1503 / 1483 | 18 | 14 | 0 | −1000 |

The WebKit estimate reached the clamp. Synthetic scheduling and callback delivery contaminate drift estimates. Chromium had real gaps under load. This is a short streaming check, not sustained hardware validation.

`node diagnostics/long.mjs` on 9631a51 simulated four hours in 38.35 s. Two independent 16 kHz sources produced constant 0.25 at −100 and +100 ppm with ideal timestamps, 160 ms lookahead and no packet loss. At 720,000 pulls the final period estimates matched to within 0.01 ppm. Both ended with 9 queued frames, zero missing, dropped or reset counts. Maximum occupancy sampled once per simulated second was 10. First and last sample checks found no glitches. This tests scheduling and queue bounds, not phase accuracy, heap plateau or real-time battery use.

## Two-context room test

Using the [loopback instructions](../demo/README.md), two contexts joined via the test WebSocket relay and exchanged PCM over real WebRTC. Chromium used the fake device WAV. Firefox and WebKit used injected MediaStreams. Both rounds required remote RMS above 0.01 and gain above zero, toggled monitoring, stopped capture and waited for expiry. Both contexts left. Remote RMS at observation was 0.088 twice on Chromium and 0.705 twice on Firefox and WebKit. Each showed gain 1.00 and zero application send drops at those observations. Those counts do not measure transport loss.

An earlier WebKit attempt received the first signal and timed out after restart. A separate attempt reported OverconstrainedError while clock RPC still worked. Replacing the instance-level test stub with a checked MediaDevices prototype override and a fresh oscillator context per request produced two successful rounds. This is a fixture fix. It does not demonstrate that a physical WebKit microphone will resume or explain the original agent’s WebRTC timeout.

## Real-device protocol

1. On a laptop and at least two phones open the HTTPS page in foreground tabs. Run the benchmark and export JSON before joining. Record OS, browser, power mode and device class separately. Repeat with Safari, Android Chrome and Edge.
2. With consent, create a private room and transfer its invitation securely. Enable microphones individually. Monitor only on one device with headphones. Check remote RMS, queue, gain and RTT. Do not retain speech, invitation codes or identifiers.
3. At three seats read distinct word lists alone, then overlap at normal and quiet levels. Have a listener tally recovered words by seat and duplicates. Repeat with one mic, with movement, fan, typing and dice. Check for delay, coloration and clipping.
4. Stop and rejoin a phone, interrupt Wi-Fi, switch tabs and lock the screen. Confirm that remaining streams continue, stopped tracks release and returning sources regain signal. Run a longer foreground session and report gaps, battery and thermal behavior. Leave all rooms and verify mic indicators go out.

No real OS microphone, mobile suspension, hardware latency, public signalling reliability, TURN traversal, long physical session, echo rejection or real meeting intelligibility was proven.
