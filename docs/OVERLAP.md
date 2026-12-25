# Can Whisper still hear the quiet speaker?

## Test and criteria

Use the [same simulated room and two voices](BENCHMARK-REPORT.md#protocol) for each path. The left microphone mainly hears A (peak 0.64), the right mainly hears B (peak 0.24). Each hears the other voice with delay, plus echo and independent noise. The right recording starts 40 ms earlier. [The renderer](../research/mix.mjs) sends the same two arrays to each mixer using the public API at 16 kHz, with 20 ms frames and 160 ms latency. The two unmixed channels are decoded individually too.

| Pair | A, louder | B, quieter |
|---|---|---|
| 0 | the little dog ran across the garden | please bring coffee before lunch |
| 1 | we found seven boxes under my desk | blue birds fly above tall trees |

In each five-second recording, either speaker starts alone at 0.5 s, both start at 0.5 s (AB), or B starts at 0.5 s and A interrupts at 1.5 s (ABlate). Compare B’s isolated hits to B’s hits in each overlap condition. Any isolated hit lost in overlap flags a recognition loss. Check the same comparison for A. Each channel or mix must yield exactly 80,000 finite samples in range, with unchanged PCM16 digests and transcripts expected after timing and lifecycle fixes on these regular inputs.

All paths use whisper.cpp v1.7.6 and the same [verified tiny.en model](BENCHMARK-REPORT.md#reproduction), English, two CPU threads, temperature zero, beam size and best-of one, no fallback or timestamps. Count exact lowercase alphanumeric tokens in any order, capped at reference multiplicity. A and B have disjoint vocabularies within each pair. A match can occur by chance. We cannot infer who said a word or when it was spoken from these counts.

## Results

**Both mixes lost every recognized B word in both overlap conditions.** Even giving B a one-second head start failed to recover any B tokens in the mixed transcript. The right mic retained three words in that condition.

| Path | A alone /14 | B alone /11 | AB A /14 | AB B /11 | A interrupts, A /14 | A interrupts, B /11 |
|---|---:|---:|---:|---:|---:|---:|
| Left mic | 11 | 4 | 12 | 0 | 12 | 0 |
| Right mic | 8 | 5 | 0 | 1 | 0 | 3 |
| Equal | 10 | 5 | 11 | 0 | 6 | 0 |
| Adaptive | 9 | 4 | 8 | 0 | 9 | 0 |

### Exact B words retained

Each cell lists pair 0 then pair 1, separated by a slash. A dash means no match.

| Path | B alone | Simultaneous | A interrupts |
|---|---|---|---|
| Left mic | before lunch / fly above | — / — | — / — |
| Right mic | please bring coffee before lunch / — | — / above | please bring coffee / — |
| Equal | please bring coffee before lunch / — | — / — | — / — |
| Adaptive | please coffee before lunch / — | — / — | — / — |

Pair 0 gives the clearest evidence. The equal mix retains five out of five B words alone and zero in overlap. In pair 1 even B’s own mic misses all six isolated words, so attributing all six losses to mixing would be misleading. “Bluebirds” does not match “blue birds”. Whisper output alone cannot establish whether a human listener could hear B.

The A ranking reverses when A interrupts. Neither strategy recovers B reliably. Keep equal as the default and preserve individual streams outside the mixer for applications that need every speaker. Two synthetic pairs and a single recognizer cannot establish field performance.

## Verification

[Reproduce the comparison](../research/README.md) or inspect the [per-file transcripts, retained words and hashes](../research/overlap.tsv). The run used Debian 13 on AMD EPYC 9V74, Node 24.22.3, Python 3.12.14, NumPy 2.3.5, SciPy 1.17.0, eSpeak NG 1.52.0 with deterministic synthesis, GCC 14.2.0 and CMake 4.5.1. No physical microphone was available.

**Parity passed.** The same probe on the committed build at `0ad3ba1` and the revised mixer at `6b66052` produced identical TSV files across all 32 cases, including decoded words and PCM16 digests. Both runs reproduced the B recognition failure. The timing fixes leave the gain formulas unchanged.
