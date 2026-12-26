# Which separator helps the quiet player?

We compared the same two Float32 microphone recordings per take with
the same greedy English decoder. The [table protocol](../table/README.md)
defines the three six-second takes, device responses, word references,
licensing and local data setup. The first and last pairs are recorded
readers. The middle pair uses synthetic D&D dialogue. Both voices are
present alongside simulated echoes, dice and recorded room sounds.
These are development examples used to select filters. Fifteen quiet
words give very little precision. One word changes the score by 6.7 points.

## Paired recognition with Whisper tiny.en

| Path | A / 29 | Quiet B / 15 | B on pair 1 | B on D&D pair 3 | B on pair 4 |
|---|---:|---:|---|---|---|
| Near mic per seat | 23 | 4 | and talk | — | illustration long |
| Equal mix | 19 | 0 | — | — | — |
| Enhanced mono | 19 | 0 | — | — | — |
| Previous live split, d84f0a6 | 23 | 6 | did not talk | — | illustration long pepper |
| Restore pending window, ae76b96 | 23 | 8 | did not talk | check my | illustration long pepper |
| Live split with leakage cancellation | 23 | 9 | and did not talk | check my | illustration long pepper |
| GTCRN before previous split | 23 | 3 | talk | — | long pepper |
| GTCRN after previous split | 24 | 7 | did not talk | my | illustration long pepper |
| Recursive MVDR | 24 | 7 | not | please check my | illustration long pepper |
| Whole-take MVDR | 24 | 10 | and did not talk | please check my | illustration long pepper |
| Whole-take AuxIVA | 21 | 10 | and did not talk | please check my | illustration long pepper |
| Two-second AuxIVA | 24 | 6 | not | please my | illustration long pepper |
| Whole-take ILRMA | 18 | 6 | — | please check my | illustration long pepper |
| SepFormer on equal mono | 17 | 4 | — | my | illustration long pepper |

[Transcripts](results.txt) list pair, path, seat, zero-lag SI-SDR,
retained tokens and the actual transcript. Each predicted token can
match one reference occurrence, ignoring order. “Unmatched” counts
remaining predictions. Matches can be accidental. Inspect the words.
“Check my deal, but not good” loses the item in “please check my
silver dagger”. Even alone on B's noisy microphone, tiny.en gets just
“please check my”. The controls show errors at several stages. Audio
separation alone cannot ensure a usable session log.

## Selection and independent checks

The old and new live builds both matched 23/29 on A. The new one
recovered three more quiet tokens and reduced unmatched predictions on
B from eleven to seven. The mean zero-lag signal score moved from 3.50
to 3.63 dB on A and from −0.16 to −0.17 dB on B. The latter is poor.
In a separate [base.en comparison](base.txt) with all decoder settings
held fixed, both builds matched A 27/29. B fell from 7 to 6 out of 15.
It lost “still and did” on take 1 and gained “my” and “pepper” on
takes 3 and 4. Keep model comparisons separate.

We varied the final per-bin mask after the same leakage subtraction.
Here s is local power divided by summed power before noise attenuation,
and c is the corresponding share after cleanup. The stronger power mask
recovered more words with base.en here, but lost eight quiet words in
the [staggered tests](../generalization/README.md). Even the capped mask,
which improved all eight seat and room signal scores, lost those words.
These losses occurred when the single combined blocks were copied to
both seats for scoring. Routing decisions can change what Whisper hears.

| Mask | tiny.en A, B | base.en A, B | Staggered tiny.en B / 21 | Mild two-mic B, dB | Echo three-mic B, dB |
|---|---|---|---:|---:|---:|
| Previous live build | 23, 6 | 27, 7 | 17 | 4.04 | 1.64 |
| Square root of s | 24, 9 | 27, 5 | 17 | 4.49 | 1.58 |
| s | 24, 9 | 27, 9 | 9 | 3.96 | 1.01 |
| Minimum of 1 and 2s | 23, 9 | 27, 7 | 9 | 4.83 | 2.08 |
| Square root of c, shipped | 23, 9 | 27, 6 | 17 | 4.53 | 1.62 |

We selected the last row to retain the staggered matches, reduce the
base.en regression and improve seven of eight signal scores. The earlier
window repair alone matched 8/15 with tiny.en and 7/15 with base.en.
Both sets informed selection. See the [additional validation](../validation/README.md)
for fresh readers and the full transcripts before drawing conclusions.

## What was tested

- The [live filters](../../docs/SPEECH.md) use the public API through
  [render.mjs](render.mjs). Route null focus to A and leave B silent
  there as in the original protocol. The first fix restores a missing
  overlap-add tail. The second learns two bounded complex leakage paths
  online. Both run in plain JS with the same latency and no model.
- [GTCRN](https://github.com/Xiaobin-Rong/gtcrn) via the pinned WASM
  experiment enhances each microphone before separation or each routed
  output afterwards. Each run starts with fresh state. Its delay is
  uncompensated, so ignore the zero-lag dB values for those rows.
- [Souden MVDR](https://docs.pytorch.org/audio/stable/generated/torchaudio.functional.mvdr_weights_souden.html)
  estimates two spatial covariance matrices using squared-power shares
  as masks, with 1% diagonal loading relative to the interfering trace.
  [compare.py](compare.py) uses a Hann window of 640 samples, 320 hop and
  1024 FFT. Compare a whole-take estimate with an exponential update
  retaining 94% of the previous matrix per hop. The latter uses past and
  current frames but is evaluated offline. Both output two continuous
  estimates and assume fixed microphone assignments. Neither uses clean
  reference masks. They bypass the live detector and speech cleanup.
- [AuxIVA and ILRMA](../blind/README.md) exploit statistical independence.
  [SepFormer](../neural/README.md) uses a trained mono separator and
  microphone correlation for seat order. See those reports for the
  different scaling, context, assignment and reproduction commands.
- Exploratory live alternatives included [GCC-PHAT](https://www.mathworks.com/help/phased/ref/gccphat.html)
  delay estimation with a single delayed gain per seat (3 to 6 quiet
  matches across six masks), and RMS compensation (6). Applying tanh
  to four times the separated signal gave 8 but reduced A's mean
  zero-lag SI-SDR from 3.50 to 2.06 dB. These were screening probes.
  The paired comparisons above have retained runners.

## Reproduce

From the repository root, follow the [table setup](../table/README.md#data-and-reproduction)
through data download and model verification. Use Node 24 and the pinned
Python versions. The builds are local ESM files. No microphone is opened.

```sh
npm ci --prefix experiments
for rev in d84f0a6 ae76b96; do
  mkdir -p "$work/$rev"
  git archive "$rev" dist | tar -x -C "$work/$rev"
done
old="$work/d84f0a6/dist"
warm="$work/ae76b96/dist"
export OPENBLAS_NUM_THREADS=1
python -B -m research.spatial.compare "$corpus" "old=$old" "warm=$warm" new=dist \
  "pre=$old" "post=$old" mvdr recursive \
  --decode "$work/build/bin/whisper-cli" "$work/tiny.bin"
curl -fL https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin -o "$work/base.en.bin"
echo "a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002  $work/base.en.bin" | sha256sum -c -
python -B -m research.spatial.compare "$corpus" "old=$old" new=dist \
  --decode "$work/build/bin/whisper-cli" "$work/base.en.bin"
```

For the mask comparison, create three copies of the compiled package
in a fresh directory. Repeat the two commands in the [staggered study](../generalization/README.md)
with the same extra build paths in the same order.

```sh
masks=$(mktemp -d)
python research/spatial/masks.py "$masks"
for model in tiny base.en; do
  python -B -m research.spatial.compare "$corpus" "root=$masks/root" "power=$masks/power" "cap=$masks/cap" new=dist \
    --decode "$work/build/bin/whisper-cli" "$work/$model.bin"
done
```
