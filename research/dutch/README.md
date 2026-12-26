# Dutch and Flemish speech with overlapping players

Four fixed pairs test the public API at `4ece17a`. We chose complete
utterances with disjoint vocabulary per pair before decoding. Pairs 0
and 1 are read speech. Pairs 2 and 3 are original tabletop lines rendered
by eSpeak NG. The Flemish samples use one male voice. The Netherlands
Dutch files use the nl_nl locale and are marked male. This is too little
material to characterize either accent or predict a group's accuracy.

| Pair | A | Quieter B | Room |
|---|---|---|---|
| 0 | FLEURS 15041258906084442615.wav | vl07332 | Mild |
| 1 | vl11949 | FLEURS 1524587398952942342.wav | Echo |
| 2 | Mira pakt haar zilveren dolk en opent de poort. | Wacht, ik cast Shield! | Mild |
| 3 | De draak valt Arwen aan met een vuurbal. | Ik rol zeventien, twaalf schade. | Echo |

## Findings

[Exact transcripts and per-seat hits](results.txt) show one clear
improvement in the mild room. A single mix missed almost every word of
the quieter recorded voice. Separation recovered seven. In echo, even
the solo recording gave just three of nine quiet reference words.

| Path | Recorded A / 17 | Recorded B / 21 | eSpeak A / 17 | eSpeak B / 9 |
|---|---:|---:|---:|---:|
| Nearest microphone | 9 | 5 | 2 | 0 |
| Equal | 7 | 1 | 4 | 0 |
| Adaptive | 7 | 1 | 2 | 0 |
| Enhanced mono | 8 | 2 | 2 | 0 |
| Separated | 9 | 7 | 6 | 0 |
| Nearest microphone, solo | 9 | 13 | 3 | 4 |
| Separated, solo | 10 | 13 | 5 | 1 |

For the 80% target we count how many of B's exact *solo* matches
also occurred during the two-person take on the same path. We count
each occurrence at most once. With separated output the Flemish B
retained 7/10 (“in van die gevallen het succes uit”). Losing “geen”
changes the meaning. The Dutch B in echo retained 0/3 (“dat was
ongetwijfeld” all disappeared). The two together retained 7/13
(53.8%). The speaker, sentence and room changed together.

With eSpeak the quiet interruption retained 0/1 and the dice roll had
no solo matches, so its retention ratio is undefined. Even in isolation,
“Shield” on the near microphone became “keel” after processing. During
overlap neither name, the spell nor the numbers survived as exact matches
on separated outputs. “Dolk” did. Whisper also produced a repeated
syllable on one track. Errors occur both in the controls and after
processing. These tests do not isolate a single cause.

## Method

Each eight-second take uses the first two microphones and room presets
from the [staggered speech study](../generalization/README.md), seed
804 plus pair number. The Dutch audio is resampled to 16 kHz, scaled
to RMS 0.055 and 0.026 and positioned at 600 and 1080 ms. Solo controls
zero the opposite source before adding the same echo and noise.
The [replay](replay.mjs) submits identical Float32 channels on a 20 ms
clock to each engine. Default buffering and one extra hop drain speech
analysis. Combined output goes to both scoring tracks. This can leak
the other person's words into the decoder. Never sum the two copies.
The [routing comparison](../validation/README.md) shows why the choice
matters.

All waveforms go through the same CPU whisper.cpp v1.7.6 multilingual
**base** model with language nl, two threads, beam size and best-of one,
temperature zero, no timestamps or fallback. Byte-identical PCM16 inputs
are decoded once. No reference text, prompts or seat labels guide
recognition. The [runner](check.py) counts exact Unicode word matches
after case folding, ignoring order and capping at reference multiplicity.
Counts cover the entire utterance, including solo parts. Digits and
number words stay distinct. A token can match by chance. These scores
are not word error rates and cannot be compared directly to tiny.en.

## Detection

Across the 12 read and eSpeak takes, using 20 ms dry RMS above 0.006 for active speech, [pooled counts](detection.txt)
show 1,522/1,541 speech frames detected (98.77%) and 233/301 overlapping
frames identified (77.41%). The processor marked 219/3,259 inactive frames
as speech, including pauses and tails. In solo controls, zero of 921
single-active frames triggered separation. In two-person takes, 98 of
319 single-active frames (30.72%) still had both channels open. The
overlap hold can extend across pauses. The pooled false split rate of
98/1,240 (7.90%) misses the 5% goal.

## Synthetic voice sensitivity

We repeated pairs 2 and 3 with local Dutch (Alex) and Flemish (Nathalie)
[Piper voices](neural.py), preserving the dialogue, slot timing, levels,
room presets, noise seeds, decoder and scoring. This changes utterance
duration and the acoustic overlap. The original eSpeak run remains
above. The extra voices are synthetic and say nothing about regional
differences in natural gameplay.

| Path | Piper A / 17 | Piper B / 9 |
|---|---:|---:|
| Nearest microphone | 11 | 2 |
| Equal | 5 | 0 |
| Adaptive | 4 | 0 |
| Enhanced mono | 5 | 0 |
| Separated | 9 | 2 |
| Nearest microphone, solo | 10 | 6 |
| Separated, solo | 7 | 6 |

The [neural voice transcripts](neural.txt) show B retaining 0/3
solo matches for the interruption and 2/3 for the dice roll (“ik”,
“schade”). B lost “Wacht” and “Shield” even though 44/48 truly
overlapping frames were flagged. In the dice take, 35/35 were flagged.
A kept “Arwen” and “vuurbal”. B's split output included the other
player's “de draak”. A positive detector flag cannot establish that
both speakers became intelligible.

An extra numeric check in [summarize.py](summarize.py) accepts either
“zeventien” or “17” and either “twaalf” or “12”, leaving exact counts
unchanged. The nearest B microphone kept “17 12” in isolation and “12”
during overlap. The separated path lost both numbers even in isolation.
The solo clips primarily exercise the combined fallback. Compare both
waveforms and the decoder's sensitivity before attributing the loss to
the separation filter. A hit count alone can hide a wrong damage value.

## Reproduce

Follow the [baseline build instructions](../../docs/BENCHMARK-REPORT.md#reproduction)
through the whisper-cli compilation, skipping the English model. Use
Node 24.22.3, Python 3.12.14, eSpeak NG 1.52.0 (nl and nl+f3, 145 wpm),
NumPy 2.3.5, SciPy 1.17.0, PyArrow 27.0.0 and SoundFile 0.14.0.
From the repository root with a dedicated scratch directory run

```sh
export OPENBLAS_NUM_THREADS=1
sh research/dutch/fetch.sh "$work/nl"
python -B -m research.dutch.detection "$work/nl" dist > "$work/detection.txt"
diff -u research/dutch/detection.txt "$work/detection.txt"
python -B -m research.dutch.check "$work/nl" "$work/build/bin/whisper-cli" dist > "$work/nl.txt"
diff -u research/dutch/results.txt "$work/nl.txt"
python -B research/dutch/summarize.py < "$work/nl.txt"
```

For the additional [Piper transcripts](neural.txt), use the same commands
and environment with the optional dependencies below. Both ONNX voices
run on CPU with one thread, seed 804 and both noise scales set to zero.
The [Alex](https://huggingface.co/rhasspy/piper-voices/blob/6992629d6fdfcf57cbf19cae34e747a532a390f6/nl/nl_NL/alex/medium/MODEL_CARD)
and [Nathalie](https://huggingface.co/rhasspy/piper-voices/blob/6992629d6fdfcf57cbf19cae34e747a532a390f6/nl/nl_BE/nathalie/medium/MODEL_CARD)
cards list CC0 fine-tuning datasets and describe their pretrained bases.
See [Piper](https://github.com/OHF-Voice/piper1-gpl) (GPL-3.0-or-later)
and [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT).

```sh
python -m pip install piper-tts==1.9.2 onnxruntime==1.32.0
sh research/dutch/fetch.sh "$work/nl" --piper
python -B -m research.dutch.check "$work/nl" "$work/build/bin/whisper-cli" dist --piper > "$work/neural.txt"
diff -u research/dutch/neural.txt "$work/neural.txt"
python -B research/dutch/summarize.py < "$work/neural.txt"
```

[Downloads and hashes](fetch.sh) pin the inputs. Audio and model weights
remain local and outside the package. Consult the respective licenses.

- [Google FLEURS](https://huggingface.co/datasets/google/fleurs),
  [Conneau et al. (2022)](https://arxiv.org/abs/2205.12446), Dutch dev
  files and normalized references under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- [dutch-vl-tts by r-dh](https://github.com/r-dh/dutch-vl-tts) uses
  Mozilla Common Voice sentences. The source repository lists
  [CC0](https://github.com/r-dh/dutch-vl-tts/blob/master/LICENSE).
  We used its [fibleep Parquet port](https://huggingface.co/datasets/fibleep/flemish-mozilla-common-voice),
  whose card lists MPL-2.0.
- [Whisper](https://github.com/openai/whisper) and
  [whisper.cpp](https://github.com/ggml-org/whisper.cpp) use MIT.
  [eSpeak NG](https://github.com/espeak-ng/espeak-ng) uses GPL-3.0-or-later.
