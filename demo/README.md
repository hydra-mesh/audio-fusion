# Running the room demo

From the repository root with Node 24, run `npm ci`, `npm ci --prefix demo` and `npm run site`. Serve the generated site with `python3 -m http.server 3081 --bind 127.0.0.1 -d site` for local tests. For other devices use the HTTPS Pages site. The library has no peer-network dependency. The demo builds an ESM bundle with esbuild from [peer-network at 1be9574](https://github.com/hydra-mesh/peer-network/tree/1be9574adfbfb86e3d2b669e9afd35f6f67aaae4). That repository declares UNLICENSED. This same-organization demo does not grant redistribution rights. See [runtime notices](THIRD-PARTY-NOTICES.md) for its dependencies.

## Fixture

A worker injects packets into the distribution build. The seed 193 linear congruential generator produces independent noise draws, a 2% packet loss probability and arrivals 22–94 ms after each frame start. Each microphone captures 400 frames. Two amplitude-modulated tones overlap at 2–6 seconds. They also reach the opposite microphones with different gains and delays. Quiet level projects the output over that overlap onto sine and cosine at 700 Hz and compares the magnitude to the original weak tone. This measures coherent retention and penalizes timing instability. The known timestamps are ideal mixer mappings. The test does not estimate offsets across devices. Timing measures synchronous push and pull wall time, excludes fixture generation and scoring, and includes startup frames. Browser timer resolution and load affect results. A/B playback uses those outputs without loudness matching.

## Live protocol

Each device mixes locally with a 300 ms target buffer. Use headphones and enable listening only on the chosen monitor. A 192-bit secret and separate 64-bit room suffix are generated locally. Treat the entire invitation as a password. Public discovery uses peer-network defaults, including Nostr signalling and STUN. No TURN service is configured. WebRTC reaches all admitted peers and does not authenticate human identity.

The binary peer-network message topic is `fusion-v1`. Its big-endian header contains epoch and sequence (uint32), monotonic capture milliseconds (float64) and rate (uint32), followed by 20 ms of mono PCM16 little endian. Binary messages preserve explicit sequence and restart epoch. At 48 kHz the per-peer payload is 97,000 bytes/s before transport overhead. Five unresolved sends are allowed. Reliable delivery can still cause late bursts. Sessions expire silent network inputs after 1.6 s without packets. Each new input uses the best available round-trip midpoint clock estimate or assumes the first frame just finished. Offset stays fixed until restart. Path asymmetry, capture buffering, first-arrival delay, drift and room acoustics can bias that estimate. RTT is not capture-to-playback delay.

## Loopback check

Install Chromium with `npx playwright install chromium`. With the local site running, start `node demo/relay.mjs` in another terminal. Then run these commands from the repository root.

```sh
ffmpeg -v error -f lavfi -i "sine=frequency=600:duration=5:sample_rate=48000" ../livetest.wav
node demo/live-test.mjs ../livetest.wav 3081
```

This uses two browser contexts, the local Trystero relay, host ICE candidates and a synthetic Chromium microphone. It checks remote signal and nonzero gain, toggles monitoring, stops and restarts capture, checks input expiry and leaves. It cannot verify audible quality, hardware, public signalling or cross-network reachability. Only localhost and 127.0.0.1 honor the test query `?relay=local`.

For Firefox or WebKit run the same live-test command with a final argument of `firefox` or `webkit`. The WAV path is ignored on these engines. The test substitutes a fresh 600 Hz Web Audio MediaStream for the hardware request. The rest of the capture graph, worker, transport and room UI execute normally. Supply an audio sink on headless Linux. The test relay binds only to loopback.
