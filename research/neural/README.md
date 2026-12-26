# Offline SepFormer on the equal mix

[SpeechBrain SepFormer WHAMR! 16 kHz](https://huggingface.co/speechbrain/sepformer-whamr16k)
is trained to split noisy, reverberant mono recordings into two voices. This
experiment uses the [community ONNX export](https://huggingface.co/codebucketsolutions/sepformer-whamr16k-onnx/tree/9e2bd8ea10824394f796a1a5229a0478dce3d119)
of SpeechBrain revision `21a5b500c6f52fddc387c5d9e5fb13ffd6f039c5`.
Only the pinned graph is downloaded. Its digest is checked before loading.
The graph passed ONNX 1.24.0 validation, uses standard opset 17 and
has no external initializer data. No model code or weights are bundled.

## Results

| Path | A / 29 | B / 15 | B on pair 1 | B on pair 3 | B on pair 4 |
|---|---:|---:|---|---|---|
| Equal mono | 19 | 0 | — | — | — |
| SepFormer on equal mono | 17 | 4 | — | my | illustration long pepper |
| [Offline AuxIVA on both mics](../blind/README.md) | 21 | 10 | and did not talk | please check my | illustration long pepper |

[SepFormer transcripts](results.txt) recover four quiet words but lose two
louder matches in aggregate compared with the mono transcript. In the
synthetic dialogue only “my” survived across both voices. These three
trials give no reason to adopt this graph. The systems differ in available
spatial information and output scaling, so these results compare whole
pipelines and cannot isolate the effect of the model alone.

## Method

The [table renderer](../table/render.mjs) provides the public equal mix
of the same simultaneous laptop/phone recordings for pairs 1, 3 and 4.
Both rendering and seat assignment use the same Float32 microphone
samples as the [spatial experiment](../spatial/compare.py). SepFormer sees
one complete six-second Float32 mono waveform at a time.
Outputs have arbitrary scale and order. To assign them to seats, choose
the permutation with the largest sum of absolute zero-lag correlations
with the two microphone recordings. This step requires both recordings.
No clean audio or transcripts guide assignment. Peak-normalize each
output to 0.95 before converting to signed PCM16.

Use the [table audit](../table/README.md) scorer convention on each
assigned channel, with the same English Whisper tiny.en, two CPU threads,
no timestamps, no fallback, temperature zero, beam size and best-of one.

## Repeat

Follow the [table data setup and licenses](../table/README.md#data-and-reproduction)
including the verified tiny.en and whisper.cpp build, then from the same
shell at repository root run

```sh
python -m pip install onnxruntime==1.32.0
url=https://huggingface.co/codebucketsolutions/sepformer-whamr16k-onnx
rev=9e2bd8ea10824394f796a1a5229a0478dce3d119
curl -fL "$url/resolve/$rev/sepformer.onnx" -o "$work/sepformer.onnx"
export OPENBLAS_NUM_THREADS=1
python -B -m research.neural.compare "$corpus" --graph "$work/sepformer.onnx" \
  --decode "$work/build/bin/whisper-cli" "$work/tiny.bin" > "$work/neural.txt"
diff -u research/neural/results.txt "$work/neural.txt"
```

The graph is approximately 106 MB. Inference uses ONNX Runtime's CPU
provider with two intra-op threads. This is a whole-recording experiment.
It does not establish streaming latency, browser performance, or behavior
with a single speaker or more than two people.

References include Subakan et al., [Attention Is All You Need in Speech Separation](https://arxiv.org/abs/2010.13154),
and Ravanelli et al., [SpeechBrain](https://arxiv.org/abs/2106.04624).
The model card lists Apache-2.0. See the export card for training data terms.
