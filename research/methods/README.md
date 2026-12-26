# Two-seat filter comparison

The question is whether more complex spatial filters preserve a quiet
speaker when microphone gain, reflections and voices change together.
This is a numerical experiment outside the package. None of the candidate
filters run in Hydra. They see only the two microphone signals. The
evaluation uses the original dry signals for scoring, never for estimating
the filters, permuting outputs or detecting speech.

## Findings

In the two familiar recorded pairs, the live split and the hybrid each
retain six of the seven B words also recognized in solo controls. That is
85.7% against the solo baseline and just 6/10 against the full reference.
The split retains “did not talk” and “illustration long pepper”. The
hybrid recovers “and” on the first pair and mishears “pepper” as
“peppermint” on the second. A rises from 20/23 with the split to 22/23
with the hybrid. The low signal scores for the quiet seat still matter.

The near microphone and WPE each score 4/10 both alone and in overlap,
yet only two of those four correct words survive in both conditions.
Online AuxIVA gives 10/10 in isolation and 0/10 at B in overlap. Its
first B transcript contains much of A's sentence. A blind source
estimate is unsafe to treat as a persistent seat or player identity.

In the held-out low-gain room the hybrid gives the highest number of
matches for each seat. On the first pair B recovers “how traitor” where
the public split gives no correct words. On the second pair B exchanges
“love” for “honor” with the same count. A recovers “sweating hands”.
The hybrid gives B another 2.33 dB during overlap, while A drops 0.13 dB.

| Room | Path | A | B | B solo | Same solo hits retained | Overlap A / B, dB |
|---|---|---:|---:|---:|---:|---:|
| Table | Split | 20/23 | 6/10 | 7/10 | 6/7 | 3.03 / −0.24 |
| Table | Hybrid | 22/23 | 6/10 | 7/10 | 6/7 | 2.55 / −0.65 |
| Low gain | Split | 19/21 | 9/19 | 11/19 | 9/11 | −1.43 / 1.94 |
| Low gain | Hybrid | 21/21 | 11/19 | 12/19 | 11/12 | −1.56 / 4.27 |

These pooled ratios hide an important failure. On low1 the public split
retains 0/2 correct solo words and on low2 it retains 9/9. Even the
hybrid recovers just 2/6 absolute B words on low1. Its favorable result
depends on a small number of tokens. Its quiet-seat signal score also
drops in the original room. Before adopting it, test startup during
speech, a changing noise source, missing microphones and whether the
gains survive the live detector and browser CPU budget.

## Inputs and controls

We fixed the four pairs before scoring. Each six-second scene has a
simultaneous take and a matched quiet-only take. A and B have disjoint
vocabularies. Both start one second into the recording, and A is louder
(utterance RMS 0.065 vs 0.034). We regenerate the exact same noise and
room for the paired control with A removed. All methods share the same
two 16 kHz Float32 waveforms. The [full results](results.txt) include
their SHA-256 digests and the per-speaker references.

- **Table** uses both recorded pairs 1 and 4 from the
  [table audit](../table/README.md), laptop at A, phone at B. The
  synthetic dialogue is excluded. Table and low-gain totals therefore
  have different denominators from the earlier three-pair comparison.
- **Low gain** changes both speakers and room. Starting with two new
  pairs of reader IDs, take the first lexical combination of complete
  3.2–4.2 second utterances with alphabetic words and no shared tokens.
  A and B hear 38% of the other voice 75 and 93 samples later,
  respectively. Add two strong reflections and 12 decaying random ones
  out to about 190 ms. Swap the device profiles, reduce B's gain to 0.65
  and add independent hiss. The runs reuse table noise classes and use
  new seeds. This is a held-out room simulation. It cannot isolate the
  individual effect of each change.
- **Controls** include the closest microphone per seat, the equal and
  adaptive mixers and the public separated path at `4ece17a`. The latter
  uses the [staggered replay convention](../generalization/README.md).
  Combined blocks go to both seat tracks for scoring. Transcribing both
  copies in a product could duplicate dialogue. Always-on two-output
  algorithms bypass the detector and only model two stationary seats.
  As a further control, `recursive` uses the
  [earlier recursive MVDR](../spatial/compare.py) on the same recordings.

## Candidate designs

All [prototypes](filters.py) use 640-sample Hann windows, 320-sample
hops and a 1024-point FFT with zero padding. They have recursive state
but the Python harness materializes whole arrays. Throughput and memory
in a live browser are untested. The calibrated and noise-aware designs
assume background alone in the first 800 ms. Their initialization can
look ahead within this interval. Removing that assumption would require
an additional noise tracker.

| Method | Design |
|---|---|
| auxiva | [Online auxiliary-function IVA](https://doi.org/10.1109/HSCMA.2014.6843261) variant with Laplace broadband norms, 0.96 covariance decay and one [iterative projection](https://sound-source-separation-python.readthedocs.io/en/latest/ssspy.bss.iva.html) sweep per hop. Initialize at identity and back-project each component to its original microphone. No permutation correction. |
| wpe | [Online weighted prediction error](https://github.com/fgnt/nara_wpe) dereverberation alone. Predict each microphone from both channels, using four taps starting two hops back. Recursive least squares uses inverse residual power, 0.98 decay and inverse covariance initialized to 0.05 times identity. |
| mvdr | Subtract measured noise power in the mask estimator. Use squared excess-power shares to weight spatial covariance updates with 0.94 decay. Add the initial noise covariance to the interfering estimate and load the diagonal by 1% of its trace plus a numerical floor. Use [Souden MVDR weights](https://docs.pytorch.org/audio/stable/generated/torchaudio.functional.mvdr_weights_souden.html) referenced to each seat. |
| mwf | Two-channel [Wiener filtering](https://doi.org/10.1002/acs.3489) with the same masked speech covariance S and interfering covariance N. Solve (S + N)w = Se for each reference vector e. |
| calibrated | Match each microphone's initial spectral RMS to the geometric mean with a gain bounded between 0.5 and 2, then apply the noise-aware MVDR. This assumes comparable ambient levels near both microphones. |
| hybrid | Apply automatic level calibration and WPE, then blend MVDR and Wiener outputs per bin. Use the local excess-power mask for MVDR and its complement for Wiener. |

These are small experiments inspired by the cited designs. They do
not replicate the authors' benchmark protocols or require their code.

## Scoring

We clip to ±1, count clipped samples and convert to PCM16 with rounding.
All ASR paths use whisper.cpp v1.7.6, tiny.en, one CPU thread, English,
temperature zero, beam size and best-of one, no fallback or timestamps.
Identical PCM uses one decode within each take pair. Count exact lowercase
alphanumeric tokens up to reference multiplicity in any order. Shared
monos are scored against each reference separately. The output columns
are take, path, seat, overlap SI-SDR, clipping count, matches/total,
retained tokens and actual transcript. Matches can be accidental.

The [summary](summary.txt) pools token counts by room. B/soloB divides B's
matched word count with A present by its solo count. This ratio can exceed
100% or look favorable on weak solo controls. The stricter retained/soloB
column counts the multiset intersection of B tokens recovered in each
matched take, then sums by room. Inspect both takes and absolute hits.
Word counts cover complete utterances, including
solo portions. Signal quality uses zero-mean SI-SDR in dB relative to dry
speech, over just the common 20 ms frames with both dry RMS levels above
0.006. Average both takes per room, with no delay compensation or seat
reassignment. This penalizes phase shifts and device response.

## Repeat

Use the [table setup and licenses](../table/README.md#data-and-reproduction)
through the data download and pinned tiny.en verification, including
NumPy, SciPy and SoundFile. The additional LibriSpeech dev-clean readers
are Arielle Lipshaw, JudyGibson, Mark Welch and M. Bertke. The clips
are scaled, mixed and filtered locally. The ESC-50 subset is for
noncommercial research. No recordings or weights are bundled.

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
mkdir -p "$work/methods"
git archive 4ece17a dist | tar -x -C "$work/methods"
python -B -m research.methods.sanity
python -B -m research.methods.check "$corpus" "$work/methods/dist" \
  --decode "$work/build/bin/whisper-cli" "$work/tiny.bin" > "$work/methods.txt"
python -B -m research.methods.summarize < "$work/methods.txt"
diff -u research/methods/results.txt "$work/methods.txt"
```

Omit `--decode` and both decoder arguments to inspect signal scores alone.
The [sanity check](sanity.py) exercises silence, identical channels, a
missing second signal and a future change following calibration. It
compares outputs before that change allowing one analysis window.
