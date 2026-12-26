# Hybrid headroom and speech detection

Both runs use `createSpeechFusion({output:'separated', separation:'hybrid'})`
on the same four [offline scenarios](README.md). In the tables `hybrid` is
[c013f25](https://github.com/hydra-mesh/audio-fusion/commit/c013f252c4052f414603753e33537fe16cabc36e)
and `tuned` uses the revised projection limit and speech detector.
The common-arrival check requires voiced inputs with correlation above 0.7.
The detector checks the crest factor to reject sharp impacts and adjusts
its speech-band threshold for shared gain. The two labels are for replay.
The public options are unchanged. We used these clips for tuning, so differences of a few
words need validation on new recordings.

## Recognition and signal quality

[Word positions and SI-SDR](tuned.tsv) use the same decoder, references,
seat routing and scoring as the original run. Positions count from one.
Each hit count covers the full take with both speakers present. Retention
counts only words recognized in both that take and the matching solo take.

| Room | A hits before → after | Quiet B hits before → after | B retained before → after | B overlap SI-SDR in dB before → after |
|---|---:|---:|---:|---:|
| NL2 | 10 → 10 | 18 → 17 | 16/16 → 16/16 | 8.42 → 8.47 |
| NL3 | 7 → 7 | 5 → 7 | 5/8 → 6/8 | −1.94 → −1.28 |
| EN2 | 13 → 13 | 24 → 24 | 24/25 → 24/25 | 5.95 → 6.58 |
| EN3 | 16 → 16 | 10 → 10 | 10/12 → 10/12 | −0.78 → −0.16 |

A keeps 46/56 hits. An extra NL3 solo hit moves retention from 41/41
to 41/42. A's SI-SDR falls by 0.08 and 0.06 dB in NL3 and EN3. B moves
from 57/79 to 58/79 hits and 55/61 to 56/61 retained. B gains positions
3 and 15 in NL3 and loses position 13 in NL2. Only position 3 was a
solo hit. NL3 still falls short of 80% retention.

[Frame counts](tuned-detection.tsv) show speech recall moving from
1,488 to 1,528 of 1,538 active frames (99.3%). NL2 loses three speech
frames while NL3, EN2 and EN3 gain 10, 2 and 31 respectively. Overlap
recall stays at 683/731. Both builds flag 218 of 807 single-active frames
as overlap (27.0%), well above the 5% goal. Three splits involve the
unused microphone in each build. The dry activity proxy counts hangover
as a false overlap.

## Isolating the output limit

In a scratch build of c013f25 we changed only the projection limit in
`src/hybrid.ts`. For each frequency bin the gain is the smaller of one
and `sqrt(multiplier * clean / (x*x + y*y + 1e-12))`. The table shows B
on the two low-gain rooms before the detector changes. The multiplier
scales the allowed power. Doubling it allows about 3 dB of headroom.

| Multiplier | NL3 hits / 16 | NL3 SI-SDR dB | EN3 hits / 13 | EN3 SI-SDR dB |
|---:|---:|---:|---:|---:|
| 1 | 5 | −1.94 | 10 | −0.78 |
| 1.5 | 7 | −1.40 | 10 | −0.24 |
| 2 | 7 | −1.28 | 10 | −0.16 |
| 4 | 7 | −1.16 | 8 | −0.13 |
| 9 | 7 | −1.11 | 9 | −0.11 |

Two gave the best signal scores among the settings that kept all ten
EN3 hits. A pure Wiener projection also gave 7 and 10 hits but reduced
NL3 SI-SDR to −2.54 dB. Mixing 25% of the local predictor back into the
original projection gave 5 and 9 hits.

## Replay

Follow the [model and tool instructions](README.md#reproduce). This Bash
example names the two sets of outputs separately before decoding. The
reported run reused transcripts only for byte-identical input PCM.

```bash
set -eu
work=$(mktemp -d)
git archive c013f25 dist package.json | tar -x -C "$work"
node research/live/replay.mjs "$work" dist hybrid
for path in "$work"/*-hybrid.* "$work"/*-hybrid-*; do
  file=$(basename "$path")
  mv "$path" "$work/${file/hybrid/tuned}"
done
node research/live/replay.mjs "$work" "$work/dist" hybrid
python research/live/decode.py "$work" "$CLI" "$MODEL" hybrid tuned
python research/live/score.py "$work" hybrid tuned > tuned.tsv 2> tuned-detection.tsv
```
