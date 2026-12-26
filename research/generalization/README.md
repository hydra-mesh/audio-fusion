# Staggered speech at two seats

These simulations use eight readers outside the [table study](../table/README.md).
They test generalization to new voices, start offsets and spatial paths.
The signal and recognition results informed candidate selection. Treat them as development
evidence. These tests cannot establish intelligibility in physical rooms.

## Reproduce

From the repository root, use Node 24, Python 3.12, NumPy 2.3.5 and
SoundFile 0.14.0. Follow [decoder setup](../../docs/BENCHMARK-REPORT.md#reproduction)
through model verification. The scripts use only LibriSpeech and the optional
Whisper decoder. Each additional dist argument replays the same in-memory
inputs with fresh engines. Prefixes 0 and 1 follow argument order.

```sh
npm ci && npm run build
mkdir -p "$work/base"
git archive d84f0a60a68864b7f4ca908f00c7d01c7d66b4c0 dist | tar -x -C "$work/base"
curl -fL https://www.openslr.org/resources/12/dev-clean.tar.gz -o "$work/dev-clean.tar.gz"
echo "42e2234ba48799c1f50f24a7926300a1  $work/dev-clean.tar.gz" | md5sum -c -
tar xzf "$work/dev-clean.tar.gz" -C "$work"
root="$work/LibriSpeech/dev-clean"
python research/generalization/check.py "$root" "$work/base/dist" dist
python research/generalization/recognition.py "$root" "$work/base/dist" dist \
  --decode "$work/build/bin/whisper-cli" "$work/tiny.bin"
```

[LibriSpeech dev-clean](https://www.openslr.org/12/) by Vassil Panayotov,
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Readers E. Tavano,
Tonia, Peter Eastman, Ransom, Wendy Belcher, Kathy Caver, calystra and
Stephen Kinford. Scripts select, scale, delay and mix recordings locally.

## Signal and detection

[check.py](check.py) takes five seconds per speaker. A starts 500 ms into
each eight-second recording. B starts another 670, 1060, 1410 or 920 ms
later. RMS levels are 0.055 and 0.026. Each near microphone hears the other
seat 49 or 58 samples later. A third microphone hears A and B at gains
0.52 and 0.46 with delays of 24 and 29 samples. Compare the same two
microphones with and without this third input. All clocks are exact.

The mild and echo conditions respectively use opposite-seat gains 0.20
and 0.42, first reflection gains 0.10 and 0.31 and independent Gaussian
noise deviations 0.001 and 0.005. Both have a second inverted reflection.
[replay.mjs](replay.mjs) feeds the same Float32 recordings to all paths.
The digest covers both rooms and all three microphones for all four pairs.

- Fixed routing uses the A and B microphone IDs throughout. Combined
  blocks serve as fallback for both seats. Missing focused tracks are
  silent. This is a scoring convention. Playing both copies would double
  the combined sound. No best permutation or lag search is allowed.
- Mean zero-centered SI-SDR uses the concatenated 20 ms frames where both
  dry RMS levels exceed 0.006, scored per pair then averaged in dB.
  Near-mic scores are shared by the two- and three-input setups.
- Counts pool frames. TP and AB count overlap decisions and correct focus
  pairs during true overlap. FP counts overlap decisions when exactly one
  dry voice is active, including brief pauses and detector hold time.
  Speech/noise counts speech flags in the initial 500 ms.

## Recognition

[recognition.py](recognition.py) uses different, complete utterances from
the first two pairs. Pair 0 uses the mild room and pair 1 uses echo.
Both have two microphones. Each B-only control removes A with the same
background noise. Score each reference on its own seat, including any
combined fallback. The two vocabularies are disjoint within each pair.

Whisper tiny.en runs on CPU with two threads, English, temperature zero,
beam and best-of one, no fallback or timestamps. Byte-identical PCM16
inputs share a decode. Hits count unordered lowercase alphanumeric matches
up to reference multiplicity. Whole-utterance scores include solo portions
and can credit accidental hits. They measure neither word order nor
speaker identification.

## Observed changes from d84f0a6

[Signal and detector counts](signal.txt) show improvements in seven of
eight seat scores. The quiet seat regressed 0.02 dB with three microphones
in the stronger echo. In that case the number of false splits fell from
226 to 192 of 583 single-active frames. Detected overlaps also fell from
360 to 350 of 411, with A and B together selected on 338 frames, down
from 342. A third microphone can displace a desired seat.

| Room and microphones | A before → after, dB | B before → after, dB |
|---|---:|---:|
| Mild, 2 | 12.21 → 13.43 | 4.04 → 4.53 |
| Mild, 3 | 12.10 → 13.23 | 4.92 → 5.23 |
| Echo, 2 | 6.80 → 6.94 | 0.61 → 1.30 |
| Echo, 3 | 6.40 → 6.69 | 1.64 → 1.62 |

The nearest individual microphones still scored highest for mild-room
SI-SDR at 15.85 and 8.42 dB. The recognition experiment uses different
speech and includes intervals outside the overlap.

[Transcripts and exact word hits](words.txt) show **unchanged recognition
counts** on these staggered takes despite the signal changes.

| Path | A with B / 15 | B with A / 21 | B alone / 21 |
|---|---:|---:|---:|
| Near microphones | 12 | 11 | 19 |
| Equal | 8 | 0 | 21 |
| Adaptive | 4 | 6 | 21 |
| Separated before | 12 | 17 | 18 |
| Separated after | 12 | 17 | 18 |

With A present, the quiet seat retained “the” twice and “vatican”,
“received”, “with”, “open”, “arms”, “egypt” in the mild room.
In echo it retained “i”, “what”, “the”, “conductor”, “had”, “said”,
“about”, “her”, “eyes”. The word “remembered” became “remember” even
in the separated B-only control.
