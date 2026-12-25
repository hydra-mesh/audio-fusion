# Synthetic speech recognition check

**Historical run.** eSpeak randomization can change synthesized input and scores between runs. See the [paired comparison](OVERLAP.md) and [deterministic reproduction steps](../research/README.md).

The old local report and exact configuration were unavailable. The pasted handover described a failure in which a mono recognizer mostly recovered the louder voice during overlap. The aim here is to test that risk independently on the actual ESM build.

## Findings

**Every mix missed all 11 quieter reference words during overlap.** The recognizer mostly followed the louder sentence. On the first pair, equal alignment recovered all five quieter words in isolation. During overlap, adaptive mixing yielded “the legal dark man across the garden” for “the little dog ran across the garden” plus “please bring coffee before lunch”. In the second pair even the near mic failed on isolated quiet speech. “Bluebird” and “blue birds” score differently under the specified normalization. Check transcripts before attributing errors to fusion alone.

| Path | A WER % | B WER % | AB WER % | A hits / 14 in AB | B hits / 11 in AB | Errors / 50 | Del | Ins | Duplicate excess |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| left | 28.6 | 81.8 | 52.0 | 12 | 0 | 26 | 11 | 3 | 1 |
| right | 50.0 | 54.5 | 96.0 | 0 | 1 | 37 | 21 | 1 | 0 |
| naive | 28.6 | 54.5 | 52.0 | 12 | 0 | 23 | 13 | 0 | 0 |
| equal | 35.7 | 54.5 | 56.0 | 11 | 0 | 25 | 12 | 1 | 0 |
| adaptive | 42.9 | 63.6 | 68.0 | 8 | 0 | 30 | 12 | 1 | 0 |
| pre | 14.3 | 54.5 | 60.0 | 10 | 0 | 23 | 13 | 0 | 0 |
| post | 28.6 | 81.8 | 72.0 | 9 | 0 | 31 | 10 | 3 | 2 |

Left is the oracle best fixed mic by total edit count. Naive and pre tied on aggregate errors. Naive ignores clock alignment and is not a robust choice under reorder or drift. GTCRN pre improved single-loud recognition, yet still lost quiet overlap and costs a model per input. GTCRN post repeated “bluebird” three times on trial 1. Adaptive lost another five words by edit count versus equal alignment. Of the synchronized methods without neural dependencies, equal is the conservative baseline for this test. The gap between equal and naive is only two edits. There is too little data to rank methods reliably. A real meeting test with human listeners and multiple recognizers is needed. No claim about intelligibility of every voice follows from nonzero PCM projections.

Across 14 noise-only files the recognizer produced six “water running” descriptions and eight blank-audio tags. Neither counts as spoken dialogue. The table excludes noise-only cases, while the TSV preserves all normalized output including tags. On trial 1 the quiet stem projection in overlap rose from −6.5 dB with equal mixing to −4.8 dB with adaptive mixing, yet its word hits remained zero.

## Reproduction

The following commands use Node 24.22.3, Python 3.12.14 with NumPy 2.3.5 and SciPy 1.17.0, eSpeak NG 1.52.0 (Debian 13), GCC 14.2.0 and CMake 4.5.1. Install eSpeak NG and its voice data locally. Its executable and data are test infrastructure only. Run these commands from the repository root with a fresh scratch directory outside the checkout.

```sh
npm ci
npm ci --prefix experiments
npm run build
work=$(mktemp -d)
git clone --branch v1.7.6 --depth 1 https://github.com/ggml-org/whisper.cpp "$work/whisper"
test "$(git -C "$work/whisper" rev-parse HEAD)" = a8d002cfd879315632a579e73f0148d06959de36
cmake -S "$work/whisper" -B "$work/build" -DCMAKE_BUILD_TYPE=Release -DGGML_NATIVE=OFF
cmake --build "$work/build" --target whisper-cli -j3
curl -fL https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin -o "$work/tiny.bin"
echo "921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f  $work/tiny.bin" | sha256sum -c -
OPENBLAS_NUM_THREADS=1 python research/score.py "$work/build/bin/whisper-cli" "$work/tiny.bin" > "$work/score.tsv"
diff -u research/score.tsv "$work/score.tsv"
python research/summarize.py < "$work/score.tsv"
```

[whisper.cpp](https://github.com/ggml-org/whisper.cpp/tree/v1.7.6) and [Whisper](https://github.com/openai/whisper) are MIT licensed. [eSpeak NG](https://github.com/espeak-ng/espeak-ng) is GPL-3.0-or-later. No test binaries, model weights, voice data or audio are distributed. These tools run offline after setup. Synthesized speech comes from the original sentences in [score.py](../research/score.py).

## Protocol

Two fixed trials use distinct utterances. Trial 0 is the development probe and trial 1 a second, held-out sentence pair. Both use the same voices and room model. Do not extrapolate to new acoustics. Each trial has four five-second 16 kHz cases. A (en-us, peak 0.64) and B (en+f3, peak 0.24) occur alone, simultaneously from 500 ms, or neither. Synthetic left hears A plus B at 0.16 gain delayed 4 ms. Right hears B plus A at 0.18 gain delayed 3 ms. Both have a 20 ms echo at 0.10 gain plus independent Gaussian noise and low tones. Right starts recording 40 ms earlier. See [mix.mjs](../research/mix.mjs) for timestamps and the 160 ms playout schedule. This fixture isolates start offset and unequal pickup. No network loss or drift is added.

Whisper tiny.en runs CPU-only with English, temperature zero, beam size and best-of one, no fallback, no timestamps. Each file is decoded as a separate utterance. Machine and toolchain differences can change transcripts. Lowercase alphanumeric runs are words. WER is edit distance divided by reference word count, summed before division. On overlap take the better of A then B or B then A per utterance. This penalizes valid interleavings and is not diarized WER. Token hits count unordered multiset intersection separately for each voice. A and B have disjoint vocabularies within each pair. A hit does not demonstrate correct order or speaker attribution. Duplicate excess counts hypothesis repeats beyond the reference multiplicity, excluding the first occurrence of unknown words. Noise-only output is reported separately. A_dB and B_dB are rough direct-path projections relative to the generated stems at the strongest tested lag, not perceptual quality, separation or intelligibility metrics.

Pre and post refer to [GTCRN WASM 0.0.3](https://www.npmjs.com/package/@sapphi-red/gtcrn-wasm/v/0.0.3) at native 16 kHz, before each adaptive input or once after adaptive output. Each run starts with fresh state. The final partial 256-sample block is zero-padded and cropped. GTCRN adds model delay. No words occur near the crop. Aligned methods exhaust the early right recording 40 ms before left during the final noise tail. These experimental arms use the WASM package under Node, independently of the browser performance probes. See the [complete normalized transcripts and counts](../research/score.tsv).

## Corpus access review

No public meeting recordings are included in these scores.

* [LibriWASN metadata](https://api.datacite.org/dois/10.5281/zenodo.7960972) lists CC BY 4.0. Schmalenstroeer, Gburrek and Haeb-Umbach (2023) describe five phones and four arrays across two reverberation conditions. For independent clocks, select individual phones or one channel per physical array. The [tooling](https://github.com/fgnt/libriwasn#database-structure) describes per-device WAV files, speaker activity CSVs and separate LibriCSS reference transcripts. Verify those transcript rights before reuse. Zenodo returned HTTP 403 here on both the record and API endpoint. No subset was retrieved.
* [CHiME-6 on OpenSLR](https://openslr.org/150/) lists CC BY-SA 4.0 and 10.5 GiB for development alone. The dataset was not downloaded for this small check. It offers natural dinner conversation for a subsequent speech test. Check synchronization preprocessing before using it as drift ground truth.
* [AMI](https://groups.inf.ed.ac.uk/ami/download/) lists CC BY 4.0 and separate audio and annotation downloads. Neither AMI nor DiPCo was evaluated. DiPCo reuse terms remain unverified.

See also the [browser candidate comparison](CANDIDATES.md), which uses other sentences and a different acoustic model. Its signal-level results cannot substitute for measured word recovery.
