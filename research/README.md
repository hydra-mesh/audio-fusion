# Reproduce the overlap audit

The [results](../docs/OVERLAP.md) compare separate microphone channels and two public mixer modes. Use the [pinned build and model commands](../docs/BENCHMARK-REPORT.md#reproduction) through the SHA-256 check, including the experiments install. The shared renderer also creates unused experimental tracks. Only left, right, equal and adaptive reach Whisper in this audit.

From the repository root in the same shell, compare the committed files at the review base with the local build using **the same updated probe**.

```sh
set -eu
mkdir "$work/base"
git archive 0ad3ba1c97972896ebe5b3d9688ebb479e770c5c dist package.json | tar -x -C "$work/base"
cp -r research "$work/base/"
ln -s "$PWD/experiments" "$work/base/experiments"
export OPENBLAS_NUM_THREADS=1
python "$work/base/research/score.py" --overlap "$work/build/bin/whisper-cli" "$work/tiny.bin" > "$work/base.tsv"
python research/score.py --overlap "$work/build/bin/whisper-cli" "$work/tiny.bin" > "$work/head.tsv"
diff -u "$work/base.tsv" "$work/head.tsv"
diff -u research/overlap.tsv "$work/head.tsv"
```

The first diff checks same-machine parity for all 32 transcripts, token matches and PCM16 digests. The second compares with the recorded environment. If it differs, check microphone hashes first, then mix hashes and finally transcripts. Different synthesis or inference builds can affect results. A change to gain policy should use these paired trials to report gains and losses for both speakers, plus independent recordings.

Each ID combines pair, speech condition and path. Blank retained lists mean no matches or an absent reference. In each condition count space-separated retained tokens across both pairs, using 14 reference words for A and 11 for B when present. The original, wider study still runs without `--overlap`.

### Why deterministic synthesis matters

The historical study seeds NumPy noise but leaves eSpeak NG randomization enabled. With eSpeak NG 1.52.0 the same B sentence produced different WAV hashes one second apart. The audit uses `-D` for deterministic synthesis. To check the difference, run this twice, then repeat without `-D`.

```sh
espeak-ng -D -s 145 -v en+f3 --stdout 'please bring coffee before lunch' | sha256sum
sleep 1
```
