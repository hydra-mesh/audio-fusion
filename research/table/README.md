# Two-seat audio quality experiment

These are historical measurements from the build at `d84f0a6`.
The [current separation study](../spatial/README.md) includes the
updated live path, the same references and additional comparators.
For current SI-SDR and detector counts see [table-signal.txt](../spatial/table-signal.txt).

The [speech processor](../../docs/SPEECH.md) is experimental. It improved
the signal scores here, but the quiet synthetic D&D line remained entirely
missing from the transcript. The software runs without a speech model.
Whisper is an external measurement tool only.

## Measured results

The same recordings were submitted to the original equal mixer, mixed
and separated. These are exact token matches in three simultaneous takes,
laptop at A and phone at B. A and B have disjoint vocabularies per pair.
Count lowercase alphanumeric matches up to reference multiplicity in any
order. A match can be accidental. For separated, score A on main and B on
second. The experiment routes null-focus blocks to main, with silence at
those positions on second. No oracle speech labels guide the processor.

| Path | A / 29 | B / 15 | B on pair 1 | B on pair 3 | B on pair 4 |
|---|---:|---:|---|---|---|
| Left microphone | 23 | 0 | — | — | — |
| Right microphone | 1 | 4 | and talk | — | illustration long |
| Original equal | 19 | 0 | — | — | — |
| Mixed | 19 | 0 | — | — | — |
| Separated | 23 | 6 | did not talk | — | illustration long pepper |

B alone on the right mic scored 1, 3 and 3. Pair 3 used “three dragons
guard the ancient tower” and “please check my silver dagger”. Even alone
the second line produced only “please check my” on the near mic.
See [all transcripts and control takes](results.txt). The other pairs
use recorded readers. Whisper tiny.en is a fixed proxy. Neither larger
models nor Dutch game dialogue were qualified here.

| Signal measure | Tuning pairs 0, 2 | Check pairs 1, 3 | Extra pair 4 |
|---|---:|---:|---:|
| A solo SI-SDR, equal → mixed (dB) | 2.54 → 4.42 | 1.65 → 3.64 | −4.78 → −3.36 |
| Noise-only RMS, mixed relative to equal (dB) | −4.54 | −1.39 | −4.37 |
| B in simultaneous takes, mixed → separated SI-SDR (dB) | −8.50 → 1.79 | −9.53 → 3.34 | −10.36 → 0.07 |
| Speech recall | 99.30% | 99.10% | 96.92% |
| Overlap recall | 98.80% | 91.73% | 98.44% |
| Overlap flag during A-only takes | 0% | 0% | 0% |
| Speech flag in background lead-in | 9.38% | 0% | 9.38% |

SI-SDR compares each output with dry speech projected onto that output
by least squares, over the whole six seconds, without lag search. It
penalizes microphone coloration and phase shifts. Means include both
device assignments. B's mixed SI-SDR regressed slightly versus equal on
the check and extra pairs. Noise RMS covers the first 960 ms. Speech and
overlap recall count 20 ms frames where either or both dry RMS levels
exceed 0.006. Hold time increases recall and can keep the second channel
open beyond overlap. The solo false split rate covers the entire A-only
take including silence. These small, simulated rooms do not establish
general accuracy.

## Tuning and setup

The [sweep](sweep.txt) varies suppression (0.4, 0.8, 1) and dominance
(2, 3, 6). Prefix m denotes mixed, s denotes separated. At 0.8 the
tuning solo score peaked at 4.42 dB with 4.54 dB less background.
Strength 1 attenuated more noise but slightly reduced both speech scores.
Dominance 3 preserved 98.8% recall and removed the 1.5% solo false split
rate at 2. At 6 recall fell to 97.89%. These defaults are a compromise.
Check scores informed development of the 340 ms hold, so these results
are exploratory. An earlier 180 ms hold gave 84.25% check recall at
dominance 2. The additional pair reuses the first set of background sounds.

Each of five pairs gets two microphone assignments and two takes (A alone
and A+B). The first second contains background. The independent dry levels
are 0.065 and 0.034 RMS over each utterance. Both mics pick up 27% of
the opposite seat delayed by 39 or 57 samples. Each has two simulated
reflections, shared delayed room noise, independent hiss and a 90 Hz hum.
A seeded burst sequence represents bouncing dice. The laptop profile
uses 95–7200 Hz and the phone 180–5500 Hz with different presence lifts.
These are illustrative filters, not measured hardware responses.

## Data and reproduction

No audio files are distributed. Use these sources only under their terms.

- [LibriSpeech dev-clean](https://www.openslr.org/12/), Vassil Panayotov,
  CC BY 4.0. Readers fling93, zinniz, Nicodemus, Sharon Bautista, John
  Rose and nprigoda. IDs and eSpeak NG dialogue are in [check.py](check.py).
- [ESC-50](https://github.com/karolpiczak/ESC-50), Karol J. Piczak,
  [CC BY-NC 3.0 and clip credits](https://github.com/karolpiczak/ESC-50/blob/33c8ce9eb2cf0b1c2f8bcf322eb349b6be34dbb6/LICENSE).
  Noncommercial evaluation only. The [nine clips](esc.sha256) include
  typing, knocks, clicks, pouring, drinking and laughter. The script
  resamples, scales, shifts and mixes them locally.

Run from the root with Node 24, Python 3.12, NumPy 2.3.5, SciPy 1.17.0,
SoundFile 0.14.0 and eSpeak NG 1.52.0. The optional decoder uses the
[pinned whisper.cpp build and model](../../docs/BENCHMARK-REPORT.md#reproduction)
through the SHA-256 check. Use that shell's work directory.

```sh
npm ci && npm run build
corpus=$(mktemp -d)
sh research/table/fetch.sh "$corpus"
export OPENBLAS_NUM_THREADS=1
python research/table/check.py "$corpus" --sweep
python research/table/check.py "$corpus" --controls --decode "$work/build/bin/whisper-cli" "$work/tiny.bin"
```

Run these commands at d84f0a6 to reproduce the historical rows. Running
them at HEAD measures the current filters. Omit both optional flags for signal scores alone. Both microphones and
all outputs use the same English decoder with two CPU threads, greedy
single candidate, temperature zero, no timestamps or fallback.
