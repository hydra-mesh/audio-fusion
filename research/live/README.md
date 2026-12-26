# First-frame speech with a quieter second voice

For the latest comparison see [hybrid tuning](tuned.md). The tables below describe c013f25.

This small offline check uses the pinned [Hydra benchmark data](https://github.com/hydra-mesh/benchmark-data/tree/cb6391416942074370ccc34032a517dc07bd0b28).
The eight utterances are from [Google FLEURS](https://huggingface.co/datasets/google/fleurs)
(CC BY 4.0, Dutch and US English test recordings). `tabletop-noise` supplies
the simulated fan and bouncing dice. The recipe trims, scales, delays and
mixes the sources. Keep audio, references and transcripts in local scratch.

## Reproduce

Use Node 24, Python 3.10+ with NumPy, whisper.cpp v1.7.6 and the original
multilingual ggml-base.bin. The decoder script checks its SHA-256. From
the package root after installing development dependencies and building,
set CLI and MODEL to the absolute paths of whisper-cli and the model.

```sh
work=$(mktemp -d)
modes='near equal adaptive mixed split gain hybrid'
git archive c013f25 dist package.json | tar -x -C "$work"
node research/live/replay.mjs "$work" "$work/dist" $modes
python research/live/decode.py "$work" "$CLI" "$MODEL" $modes
python research/live/score.py "$work" $modes > words.tsv 2> detection.tsv
```

All methods receive the same input frames per take. Near uses the unprocessed
microphone closest to each voice. Equal and adaptive use createAudioFusion.
Mixed, split and hybrid use createSpeechFusion with the defaults for mixed,
separated, and separated with hybrid enabled respectively. Gain is an
ablation in a temporary copy of the build. It retains the hybrid level
control, calibration and detector, then applies the default mask in place
of the final hybrid filter. The replay script checks the replacement site.
Each combined
frame goes to both scoring tracks. A focused frame goes to the corresponding
microphone, leaving silence if it was absent. This is an evaluation convention.
A focus does not identify a speaker.

Within each language, sort the four `fleurs-smoke` IDs in ascending order.
The 2-mic room uses clips 1 and 3, the 3-mic room clips 2 and 4. In each
pair A starts at 0.065 RMS and B at 0.033 or 0.021. Each starts in the
first 20 ms frame exceeding half the intended RMS. Both rooms include
two reflections, leakage and background noise. The 3-mic room adds a
vacant microphone, stronger echoes and noise, and scales all inputs by
0.24. Room and microphone count vary together, so this cannot isolate
the effect of adding a microphone. The clips are a smoke set and the
scenarios were fixed before decoding. Reuse for detector development
precludes independent validation.

## Reading the results

[Word counts](words.tsv) cover the entire utterance, including solo tails.
For each seat, exclude words present in the other reference. Case-fold
and split on non-alphanumerics. Count occurrences up to reference frequency.
Solo is the same room and method with just that voice. Both counts hits
with both voices present. Retained intersects the two sets of hits, including
multiplicity. Positions index the full reference starting at one, assigning
repeats left to right. These are lexical matches, without time alignment or
a penalty for extra words. The same correct word may occur by chance.
Whisper uses a fixed language, two CPU threads, greedy decoding, temperature
zero, no fallback, no timestamps and identical PCM16 conversion.

[Frame counts](detection.tsv) use activity in each clean 20 ms frame above
20% of that trimmed clip's RMS. Speech hits require at least one active
source. Overlap hits require both. Pair hits also require the two occupied
microphones. False overlap includes detector hangover on single-active
frames. Other pair counts every split routed outside the occupied pair.
Pair columns are inapplicable to mixed output.
SI-SDR compares each output with its clean voice on the simultaneous frames
only, removing the mean and keeping the public clock alignment. Timing
changes can therefore reduce that score.

## Results

The unprocessed near microphones remain competitive. Hybrid recovers
14 additional quiet words over default separation, mostly in the two
low-gain rooms. Ten come from the front end and four more from the final
filter with identical routing. That filter costs one A hit in NL3 and
improves B's simultaneous SI-SDR in all four cases by 0.64 to 2.14 dB.
It reduces A's SI-SDR in both mild rooms. We verified that the default
paths produced the same PCM as 6daa4dc on these inputs.

| Method | A hits / 56 | A retained / solo | Quiet B hits / 79 | B retained / solo |
|---|---:|---:|---:|---:|
| Near mic | 41 | 41/43 | 58 | 57/64 |
| Equal | 25 | 25/44 | 10 | 10/61 |
| Adaptive | 18 | 18/43 | 32 | 32/65 |
| Mixed | 21 | 21/41 | 20 | 20/56 |
| Split | 38 | 38/41 | 43 | 42/56 |
| Gain control | 47 | 42/42 | 53 | 51/61 |
| Hybrid | 46 | 41/41 | 57 | 55/61 |

| Quiet B | Split retained / solo | Hybrid retained / solo | Hybrid hits / reference |
|---|---:|---:|---:|
| NL2 | 16/16 | 16/16 | 18/22 |
| NL3 | 2/6 | 5/8 | 5/16 |
| EN2 | 24/25 | 24/25 | 24/28 |
| EN3 | 0/9 | 10/12 | 10/13 |

Hybrid retains 90% of quiet solo hits overall. NL3 still misses the 80%
target. Frame-level overlap recall rises from 465/731 to 683/731,
while false overlap rises from 164/807 to 218/807 single-active frames.
Three hybrid splits involve the vacant microphone. Speech detection
reaches 1,488/1,538 active frames (96.7%). The 98% speech and under-5%
false overlap targets remain unmet. This supports keeping hybrid opt-in
and testing actual table recordings before changing defaults.
