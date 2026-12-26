# Blind separation on complete recordings

Can two microphones recover more quiet words if the separator can look ahead?
We processed the same six-second [table inputs](../table/README.md) for pairs
1, 3 and 4, laptop at A and phone at B. The table experiment supplies
the data, microphone simulation, baseline results and scoring rules.
The streaming row refers to the original separated path at `d84f0a6`.
All methods receive the same Float32 microphone samples. Blind separation
promotes these values to Float64 before the short-time Fourier transform.
[Full transcripts](results.txt) include the retained words at both seats.

| Path | A / 29 | B / 15 | B on pair 1 | B on pair 3 | B on pair 4 |
|---|---:|---:|---|---|---|
| Equal mono | 19 | 0 | — | — | — |
| Streaming baseline | 23 | 6 | did not talk | — | illustration long pepper |
| Offline AuxIVA | 21 | 10 | and did not talk | please check my | illustration long pepper |
| Chunked AuxIVA | 24 | 6 | not | please my | illustration long pepper |
| Offline ILRMA | 18 | 6 | — | please check my | illustration long pepper |

**AuxIVA recovered four more quiet words than the streaming baseline while losing
two A matches.** It still missed “silver dagger” in the synthetic line.
These three examples cannot predict recognition in other rooms. The batch algorithms
assume two sources and can swap seats if microphone placement changes. A streaming version would need separate latency, stability
and solo-speech tests. Neither method ships in the browser package.

## Method

The [AuxIVA implementation](https://sound-source-separation-python.readthedocs.io/en/latest/ssspy.bss.iva.html#ssspy.bss.iva.AuxLaplaceIVA)
uses a multivariate Laplace model to exploit dependence across frequencies.
[Gaussian ILRMA](https://sound-source-separation-python.readthedocs.io/en/latest/ssspy.bss.ilrma.html#ssspy.bss.ilrma.GaussILRMA)
models each source's power spectrogram with two low-rank components,
using NumPy seed 0. Both use a Hann window of 1024 samples, hop 256
and 30 iterations with iterative projection. We invert the estimated
demixing matrix and assign the source with the higher fraction of its energy
at the left microphone to A. Each seat receives its own microphone's
projection of the assigned source. No references, decoder outputs or room
parameters guide separation.

### Shorter context

The chunked variant starts AuxIVA from scratch on each two-second window,
with a 1.5-second hop, linear 500 ms crossfade and zero padding at the end.
The transform and demixing workspace are bounded by one window. The offline
scoring harness still holds the input and both assembled outputs. Independent
seat assignment can switch between windows. The first output requires two
seconds of audio plus computation, well beyond 160 ms mixer latency.
Chunking yielded one more A hit than the streaming baseline and the same
number of B hits, with different words. Keep whole-take AuxIVA as an
offline comparator when quiet speech matters. The extra delay of chunking
brings no overall B improvement here.

## Repeat

Follow the [table setup and data licenses](../table/README.md#data-and-reproduction)
through corpus download, including the verified Whisper model and CLI.
From the repository root in the same Python environment run

```sh
python -m pip install ssspy==0.2.0
export OPENBLAS_NUM_THREADS=1
python -B -m research.blind.compare "$corpus" --decode "$work/build/bin/whisper-cli" "$work/tiny.bin" > "$work/blind.txt"
diff -u research/blind/results.txt "$work/blind.txt"
```

All eighteen waveforms use the table's signed PCM16 conversion with clipping,
Whisper tiny.en in English, CPU only, two threads, beam and best-of one,
temperature zero, no timestamps or fallback. Scores count exact lowercase
alphanumeric tokens up to reference multiplicity on the assigned channel.
