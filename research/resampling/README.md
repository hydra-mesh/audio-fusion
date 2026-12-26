# Speech input conversion at device rates

The speech processor now filters before converting to 16 kHz. A simple
average let high frequencies fold into the speech band. Filtering helped
in a controlled interference test. We did not change the core mixer.

## What reached Whisper?

We replayed eight Google FLEURS test utterances (four Dutch and four US
English) from the pinned [Hydra data](https://github.com/hydra-mesh/benchmark-data/tree/2fc3d643261e7835da21d7cbfc4891881de9523f).
Each row below pools four utterances. The [per-clip results](results.txt)
count exact word occurrences and case-folded word edit distance. A hit
ignores order and cannot penalize extra words. Edits count substitutions,
deletions and insertions. Lower is better for edits.

| Input | Hits before → after | Edits before → after |
|---|---:|---:|
| Dutch clean | 48 → 49 / 74 | 31 → 30 |
| English clean | 81 → 80 / 88 | 8 → 9 |
| Dutch with interference | 41 → 49 / 74 | 46 → 31 |
| English with interference | 68 → 81 / 88 | 32 → 8 |

Clean totals were unchanged, with one extra Dutch hit on nl1 and one
lost English hit on en5. Under interference, word error rate fell from
78/162 (48.1%) to 39/162 (24.1%). Seven clips gained hits. NL3 kept 12 hits and improved from 13 to 11 edits. This is
a single-voice stress test for aliasing. It says little about overlapping
voices, room noise below 8 kHz or physical microphones.

Each utterance's 16 kHz waveform was upsampled to 48 kHz (even index) or
44.1 kHz (odd index) with SciPy resample_poly. The second take adds
seeded Gaussian noise passed through an eighth-order Butterworth bandpass
design at 9.5–15 kHz, scaled to the signal's standard deviation before
input clipping. This is intentionally strong interference. The relative
error column is 10 log10 of squared error energy divided by reference
energy. Reference PCM is the old mixed speech path at native 16 kHz.
Both takes have lower error for every clip with the new converter.
The output remains a continuous 16 kHz timeline. No speech gating.

## Implementation and limits

[Polyphase resampling](https://docs.scipy.org/doc/scipy/reference/generated/scipy.signal.resample_poly.html)
and the [TorchAudio filter width and rolloff examples](https://pytorch.org/audio/stable/tutorials/audio_resampling_tutorial.html)
informed the design. This implementation uses a Hann-windowed sinc
centered at the exact fractional input time, with a nominal cutoff of
7.28 kHz and radius of eight output samples. Each phase has unit DC gain.
This trades some response near 8 kHz for lower aliasing. A stream already
at 16 kHz bypasses conversion.

Per source the kernel table uses at most 320 phases × 96 doubles (240 KiB).
48 kHz needs only one phase. The queue retains up to 128 packets with
at most 512 floats each, including edge samples (256 KiB payload).
Arriving neighbours repair both sides of the seam while queued. Endpoints
without a neighbour use reflection. There is no added packet delay.
Late packets cannot repair audio that has already played.

## Reproduce

Use Node 24, Python 3, NumPy 2.3.5, SciPy 1.17.0 and the
[fixed decoder](../live/README.md#reproduce) with multilingual base.
From the project root after npm ci and npm run build, set CLI and MODEL.
Keep the scratch directory outside Git. Sources are Google FLEURS,
CC BY 4.0, resampled and mixed as described above.

```bash
set -eu
work=$(mktemp -d)
git archive 135551b dist package.json | tar -x -C "$work"
node research/resampling/replay.mjs "$work"
python3 research/resampling/signals.py "$work"
node research/resampling/replay.mjs "$work" box="$work/dist" adj=dist
python3 research/live/decode.py "$work" "$CLI" "$MODEL" box adj
python3 research/resampling/score.py "$work" box adj
node research/resampling/cpu.mjs "$work/dist" dist
```

## CPU tradeoff

After [Node CPU profiling](https://nodejs.org/api/cli.html#--cpu-prof-interval)
we folded the forward [FFT permutation](https://cp-algorithms.com/algebra/fft.html)
into windowing, used a fixed twiddle stride and reused reference power
across lag candidates. In isolation those changes produced identical
PCM and flags on room-pair and reduced median thread CPU by 5.1% over 24
alternating room-pair runs and 3.1% over six longer runs.

With **all changes** the four-mic synthetic hybrid replay above took
0.644 → 0.581 ms per emitted block at native rate and 0.637 → 0.656 ms
with 48 and 44.1 kHz plus two native inputs. These are medians of ten
alternating runs after warmup on a shared Node 24 host. Each run includes
158 pushes per device and 150 pulls. CPU noise is large. The extra filtering
can cost more than the FFT saves. These figures are not latency guarantees.

## Timing under contention

We first ran `npm run test:endurance` sequentially, then repeated all
four commands concurrently on a shared four-core Node 24 host with the
final build. The four-hour clock replay and each one-hour speech replay
passed. The peak queue held nine packets. Both hybrid runs recovered all
54 rejoins within seven blocks. These accelerated replays measure processing
time, including scheduling interruptions. An individual slow call does
not establish that a browser lost audio.

| Hybrid hour | p95 ms | Maximum ms | Steps above 20 ms / 180000 |
|---|---:|---:|---:|
| Sequential | 0.47 | 86.24 | 17 |
| Concurrent | 0.59 | 76.72 | 206 |

The 12-second local hybrid browser worker termination test returned audio
after 290 ms in Chromium, 264 ms in Firefox and 284 ms in WebKit. Each
had zero timestamp gaps in this run. The earlier intermittent WebKit
gap remains a reason to check on real devices.
