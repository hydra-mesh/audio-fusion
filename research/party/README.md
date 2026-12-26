# Virtual game tables

**Keep the defaults.** A sweep on two voices found more overlaps but
frequently split a single voice. The same setting on eight new readers
gave the quiet seats eight word matches instead of three, alongside
64.74% false overlaps. That would send many unnecessary jobs to Hydra.
No production mask or threshold changed in this round.

## Test design

[The sweep](sweep.py) tests all 110 combinations of suppression 0.0–1.0
in steps of 0.1 and integer dominance 1–10. The two eight-second development
recordings use the first two pairs from [the staggered study](../generalization/README.md)
with A at 0.5 s, B at 1.5 s and noise seeds 918 and 919. Use mild then
echo acoustics. The score for each room is 0.4 × A overlap SI-SDR plus
0.6 × B overlap SI-SDR plus 5 × (speech recall + overlap recall − false
split fraction) minus 0.05 × background dB relative to equal. Background
uses the first 460 ms. These are exploratory weights. Average both rooms,
then test only the winner and defaults on the validation tables. CPU times
are observational and never affect rank. [Full ranking](sweep.txt).

| Development | Suppression | Dominance | Quiet SI-SDR | Overlap recall | False split | Background vs equal |
|---|---:|---:|---:|---:|---:|---:|
| Default | 0.8 | 3 | 0.76 dB | 78.29% | 44.54% | −13.51 dB |
| Winner | 0.1 | 1 | 10.24 dB | 99.12% | 63.53% | +0.61 dB |

[Scene renderer](scene.py) places players and microphones evenly on
concentric circles. Table radii are 1, 1.35 and 1.6 m. Each player leans
in and out by 19 cm. A continuously varying delay uses 343 m/s, with
inverse distance gain, three simulated reflections, alternating laptop
and phone responses, independent hiss, a chair scrape approximation,
dice, hum and the recorded ESC-50 sounds including laughter and liquid.
These illustrative paths do not measure real device responses. Each pair
speaks in one six-second turn. Repeat the turns with only even, then only
odd seats audible. Distance, noise, timing and level repeat. The processor
runs continuously, so filter histories differ. The exact same Float32
recordings go to each public engine through [replay.mjs](replay.mjs).

For detection, an active voice exceeds 0.006 dry RMS per 20 ms. Speech
recall uses any active voice, overlap recall uses at least two, false
split uses exactly one. Noise flags cover the first 500 ms of each turn.
Holds and preceding tails count. See [measurements and transcripts](results.txt).

| Default | Speech recall | Overlap recall | False split | Speech in noise window |
|---|---:|---:|---:|---:|
| 4 voices / 2 mics, game | 95.28% | 4.49% | 7.79% | 18.00% |
| 6 / 4, game | 97.62% | 36.64% | 7.51% | 24.00% |
| 8 / 6, readers | 92.90% | 45.70% | 3.61% | 18.33% |
| 8 / 6, game | 98.21% | 31.98% | 10.20% | 18.33% |
| 8 / 6, game with instrumental music | 99.06% | 31.98% | 8.18% | 82.00% |

Music increased false activity substantially. The higher speech recall
with music does not establish improved intelligibility. The optional
12-second original instrumental was generated with Sound, then looped
at 0.009 RMS. SHA-256 of the local WAV is
`9cad9a861ee286bec7e1c77c7ba397c8480ab3dacee2bd5bef5807a76d66c757`.
Audio is excluded from Git. Omit this optional sensitivity check or
supply a licensed loop via `--music`. Other rows require no music.

## Recognition

Use the closest nominal microphone for each seat, rounding ties up around
the circle. A shared focus is possible, including seats 2 and 3 of the
eight-reader scene. Score each seat's track independently, copying null
blocks to every scoring track and leaving an absent focus silent. Do
not sum those copies. No clean speech guides selection. Whole-turn token
matches use the [table convention](../table/README.md), greedy tiny.en,
one CPU thread, no prompts, fallback or timestamps. Reference vocabulary
is disjoint within each pair. A match can occur by accident. Both controls
and overlaps go through the same speaker path. Results are small samples.

| Eight readers | Even / 42 | Quiet odd / 32 |
|---|---:|---:|
| [Near microphones](near.txt) | 25 | 6 |
| Equal | 24 | 5 |
| Adaptive | 22 | 5 |
| Mixed | 24 | 6 |
| Separated | 24 | 3 |
| Sweep winner | 23 | 8 |
| Separated solo | 31 | 24 |
| Winner solo | 31 | 22 |

The default retained 0/10, 3/7, 0/5 and 0/2 of the four quiet seats'
solo matches. Only “not in nature” survived. The winner also kept
“with deep and genuine regret”. The four-player synthetic scene yielded
6/12 and 0/7 on default separation, versus 7/12 and 1/7 solo. The quiet
synthetic control itself is weak. These results argue against promising
recognition based on microphone count or detection alone.

## Continuous encounter

[Encounter](encounter.py) replays the same eight-character script on two,
three, four, five and six simulated microphones. The DM narrates repeatedly,
one character speaks quietly and another raises their voice by level change.
All dialogue uses eSpeak NG. The 72 seconds include 1,731 single-active
frames, 436 with two voices and 81 with three or four. [Counts](encounter.txt)
show that adding microphones increased detected two-voice frames from 20
to 284 but also increased false splits from 18 to 149. Only two estimates
can be emitted, regardless of the number of people talking. The six-mic
p95 was 2.101 ms here. Other concurrent benchmarks produced values above
3 ms. CPU timings depend on scheduling.

## Repeat

Use the [table setup and data licenses](../table/README.md#data-and-reproduction)
including the decoder, eSpeak NG, ESC-50 and LibriSpeech dev-clean.
Additional readers from LibriSpeech by Vassil Panayotov (CC BY 4.0)
are S R Colon, David Mix, Winston Tharp, iamartin, badey, Michael Packard,
Jennifer Wiginton and thestorygirl. The renderer moves, scales, filters
and combines the original recordings locally. No recorded voices ship.

```sh
export OPENBLAS_NUM_THREADS=1
python -B -m research.party.sweep "$corpus" > research/party/sweep.txt
python -B -m research.party.scene "$corpus" --decode "$work/build/bin/whisper-cli" "$work/tiny.bin" > research/party/results.txt
python -B -m research.party.near "$corpus" --decode "$work/build/bin/whisper-cli" "$work/tiny.bin"
python -B -m research.party.summary
python -B -m research.party.encounter "$corpus"
```

The timing columns and optional music rows can differ on replay.
