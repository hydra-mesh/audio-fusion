# Packet memory and recovery

Run from the root after `npm ci && npm run build` on Node 24. All clocks are
accelerated. One tick submits any available packets and pulls one public
20 ms block. The test checks the timestamp, shape and every output sample.

```sh
node diagnostics/long.mjs 14400
node --expose-gc diagnostics/session.mjs 1200
node --expose-gc diagnostics/session.mjs 3600 hybrid
PROFILE_PACKETS=1 node diagnostics/session.mjs 600
```

## Input clock accuracy

The central `@hydra-mesh/benchmark-data` package supplies `clock-pair` 1.0.0
offline. Manifest SHA-256 is
`331793f32761ad707fe85bd822fb424c8188f3ce87791221da2ec19fb72f7076`.
The two triangle waves play at −100 and +100 ppm. The independent analytic
reference in [long.mjs](long.mjs) checks each output sample. In four virtual
hours (720,000 pulls) the peak error after clock acquisition was 1.49 × 10⁻⁸.
Neither source reported missing packets, drops or resets. The largest
post-pull queue was nine packets per microphone.

## Allocation comparison

Repeat the last command in a checkout of `6daa4dc` with the current
`diagnostics/session.mjs` copied in. The profiler wraps explicit Float32Array
construction in that Node process and hashes consecutive channel PCM bytes
in emission order. It includes fixture creation. Ignore timings with this
flag. Run memory comparisons in fresh processes without the profiler.

The new engine reuses at most one retired 320-sample packet and one
conversion scratch buffer per source. A speech pull skips the unused
ordinary mix. The caller still owns each returned PCM array.

| Default separated path | 6daa4dc | Reuse enabled |
|---|---:|---:|
| Float32Array constructions in 10 minutes | 152,996 | 47,410 |
| Total constructed bytes | 254,814,720 | 60,720,640 |
| RSS in MB at minutes 1 / 10 / 20 | 55.87 / 71.14 / 90.44 | 49.48 / 52.48 / 56.98 |
| JS heap in MB at minute 20 | 4.97 | 4.97 |
| ArrayBuffers in MB at minute 20 | 0.813 | 0.819 |

Both 10-minute runs emitted identical PCM with SHA-256
`37e571acf0c473c1ee23d12237f975351c1dea0425d86da9e99925688ee94e99`.
Both 20-minute runs recovered all 18 returns within six ticks. The memory
comparison isolates the engine change with the same speech processor on
both sides. Each minute we request GC twice, yielding a turn after each
request to let pending frees complete. ArrayBuffers include the 0.48 MB
timing array. The reduced allocation volume and lower observed RSS do
not establish a fixed RSS bound. Allocator behavior varies across runs.

## Hybrid under interruptions

On Node 24.22.3 the one-hour hybrid run produced 180,000 blocks, including
51,815 splits. It injected 651 late packets and withheld 1,010 further
packets outside outages. Source 1 was removed for two seconds each minute
and its packets suppressed for two minutes every ten minutes. All 54
eligible returns reached nonzero source RMS within seven ticks (140 ms).
All 720 simultaneous-tone checks detected overlap. The queue peaked at
nine packets. ArrayBuffers measured 1.781 MB at minutes 1, 30 and 60,
including a 1.44 MB timing array. JS heap measured 4.92, 5.08 and 5.09 MB
and RSS measured 52.11, 59.15 and 68.49 MB at those same checkpoints.

On the shared host p95 was 0.554 ms. 533 ticks exceeded 20 ms, up to
88.59 ms. These are elapsed enqueue and pull times. Virtual continuity
does not guarantee real-time delivery. These tones exercise the signal
path and state transitions. Speech recognition needs a separate evaluation.
