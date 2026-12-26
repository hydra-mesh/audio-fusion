# Held-out speech check

We fixed the candidate and the following six new LibriSpeech readers
before decoding. No pairs were replaced after seeing model output.
We took the next three reader pairs in lexicographic ID order after
excluding the table and generalization readers. Within each pair, use
the first combination in sorted chapter-path and transcript order with
alphabetic words, no shared vocabulary and both durations between 3 and
5.5 seconds. The complete utterances and their echoes fit the eight-second
window. Each pair uses two microphones.

| Batch / index | A | B | Room | B delay after A |
|---|---|---|---|---|
| 0 / 0 | 251-118436-0001 | 2803-154320-0002 | Mild | 670 ms |
| 0 / 1 | 2902-9006-0000 | 3000-15664-0000 | Echo | 1060 ms |
| 1 / 0 | 3081-166546-0003 | 3170-137482-0014 | Mild | 670 ms |

[The runner](heldout.py) reuses the [recognition protocol](../generalization/recognition.py)
including both rooms, their noise seeds and the quiet-only controls.
The final pair repeats the mild preset, including its noise. All paths
use identical input and the same CPU Whisper tiny.en settings. Count
exact lowercase alphanumeric hits in any order, capped at reference
multiplicity. Whole-utterance scores can include solo portions and
accidental matches. These are simulated rooms, with only one female
reader and five male readers.

## Results

[Full transcripts](results.txt) include the references. Build 0 is
`d84f0a6` and build 1 is the revised processor. The revised build produced
identical Float32 tracks to the frozen candidate on all six takes.
The split path sends unfocused combined blocks to both seats.

| Path | A with B / 33 | B with A / 22 | B alone / 22 |
|---|---:|---:|---:|
| Near microphones | 29 | 11 | 19 |
| Equal | 28 | 1 | 17 |
| Adaptive | 25 | 2 | 17 |
| Split before | 31 | 9 | 19 |
| Split after | 29 | 9 | 19 |

**The revised separator lost two A words and gained no B words here.**
In echo, A lost “such an”. In pair order the B hits with A present
were “them”, “and”, and “never fear you shall see him again” on both
builds. These results limit any claim of general improvement.

### Does routing change the outcome?

The [second replay](routing.py) applies the table convention. Unfocused
blocks go to main alone. Replace each corresponding 20 ms B block with
silence, preserving all timestamps. The [B transcripts](routing.txt)
list pair-condition-build, focused block count, score, hits and text.

| Pair in order | B with A before | B with A after |
|---|---|---|
| First | their ×2, friends, best | their ×2, friends, did, best |
| Second | and, memories | — |
| Third | never fear you shall see him again | never fear you shall see him again |
| Total | 13/22 | 12/22 |

This convention discards B speech outside detected overlap. **Every
B-only control was silent** on the secondary output. Whisper returned
“you” even on silence, registering a spurious 1/22 on each build.
Keep the main stream when preserving solo speech matters.

## Repeat

Use the [generalization setup](../generalization/README.md#reproduce)
through the assignment of `root`, including the verified decoder, data,
baseline archive and local build. From the project root run

```sh
export OPENBLAS_NUM_THREADS=1
python -B research/validation/heldout.py "$root" "$work/base/dist" dist \
  --decode "$work/build/bin/whisper-cli" "$work/tiny.bin" > "$work/validation.txt"
diff -u research/validation/results.txt "$work/validation.txt"
python -B research/validation/routing.py "$root" "$work/base/dist" dist \
  --decode "$work/build/bin/whisper-cli" "$work/tiny.bin" > "$work/routing.txt"
diff -u research/validation/routing.txt "$work/routing.txt"
```

[LibriSpeech dev-clean](https://www.openslr.org/12/) by Vassil Panayotov,
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Readers Mark Nelson,
aquielisunari, dexter, Brian von Dedenroth, Renata and VOICEGUY.
The script scales, delays and mixes these recordings locally.
