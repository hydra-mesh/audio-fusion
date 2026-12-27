# Known microphone sensitivity offsets in a four-device room

Use `inputGainDb` only for a known, stable level difference between
capture devices. We replayed the [three Dutch MLS pairs](README.md#dutch-readers-in-a-furnished-room)
with the same hybrid settings as `f6fe1d7`. In the combined mismatch
case the detector flagged 489 of 730 simultaneous frames yet never selected
both occupied microphones during simultaneous speech. Compensation
restored 160 correct pairs and 34 quiet words, the original scores.

## Test conditions

[The fixture](calibration.mjs) changes **captured microphone samples**
after the room response and device profile. A gain change affects
every voice reaching that microphone. The reader levels, timing,
other devices and reference texts stay fixed. For each device the
simulated capture stage multiplies by a known factor, clamps to ±1
and stores Float32 samples. The test passes these samples through
`pushFrame`. The corrected runs configure the inverse factor in dB
on the engine. We used exact powers of two to check reversibility.

| Label | Phone beside B, ID 1 | Rear phone, ID 3 |
|---|---:|---:|
| baseline | 1 | 1 |
| back | 1 | 2 |
| nearB | 0.5 | 1 |
| both | 0.5 | 2 |
| loud | 1 | 4 |

For example, to compensate the `both` condition, the caller provides
the following settings at creation.

```js
const db = 20 * Math.log10(2)
const mixer = createSpeechFusion({
  output: 'separated',
  separation: 'hybrid',
  inputGainDb: {'1': db, '3': -db}
})
```

The fixture calls `estimateInputGainDb` on a separate one-second fan
signal from the central `tabletop-noise` set, scaled to 0.125 peak.
The simulated second recording has the device offset and a 32-sample
delay. The estimated corrections match the exact inverses of all three
factors. This checks a controlled scalar offset, without room effects
in the calibration signal. In practice, capture the same
reference sound from the same position with fixed gain, check for
clipping and use `estimateInputGainDb(reference, measured)`. Recheck
after a device or capture setting changes. A single level adjustment
cannot undo automatic gain changes, frequency response or reverberation.

## Results

The word metric counts seat-exclusive reference words in the full
two-reader take. Retained words also occur in that condition's solo
decode. Routing uses only simultaneous frames. False overlap uses
only single-active frames in the two-reader takes.

| Capture | A hits / 90 | A retained / solo | Quiet B hits / 85 | B retained / solo | Overlap hits / 730 | Correct pair / 730 | False overlap / 1,423 |
|---|---:|---:|---:|---:|---:|---:|---:|
| baseline | 27 | 23/48 | 34 | 29/47 | 457 | 160 | 553 |
| back | 23 | 19/32 | 16 | 12/47 | 544 | 2 | 913 |
| nearB | 34 | 31/53 | 10 | 6/22 | 468 | 5 | 554 |
| both | 24 | 21/43 | 12 | 11/33 | 489 | 0 | 613 |
| fixback, fixnearB or fixboth | 27 | 23/48 | 34 | 29/47 | 457 | 160 | 553 |
| loud | 24 | 20/40 | 13 | 13/48 | 273 | 0 | 417 |
| fixloud | 26 | 21/48 | 35 | 30/47 | 460 | 161 | 553 |

| Quiet B | baseline | back | nearB | both | Each ±6 dB correction |
|---|---:|---:|---:|---:|---:|
| NL0 / 23 | 14 | 7 | 3 | 4 | 14 |
| NL1 / 29 | 7 | 3 | 6 | 2 | 7 |
| NL2 / 33 | 13 | 6 | 1 | 6 | 13 |

Making the phone beside B quieter increased A's hits from 27 to
34 while losing 24 of B's hits. Increasing rear phone gain alone
raised overlap recall but reduced correct pairs to two.

None of the ±6.02 dB offsets clipped. In all three corrected runs,
the saved PCM of every active seat in every take matched baseline
byte for byte. All frame counts matched too. Identical audio reused
the same transcription. The nominal result still misses many quiet
words. Calibration removes a known level error without solving
speaker separation.

At +12.04 dB on the rear phone, capture clipped 46, 464 and 231
samples in the respective two-reader takes. Correct pairs rose from
0 to 161 after correction, but the PCM differed from baseline.
The corrected run gained one quiet hit in NL1 and lost one A hit
in NL2 compared with baseline. A word count cannot demonstrate
restored peaks. Lower capture gain before clipping to preserve them.

## Reproduce

Follow the [room dataset setup](README.md) and [decoder setup](../live/README.md#reproduce).
Use the same multilingual Whisper base model and greedy decoder in
every arm. Keep audio and transcripts in local scratch. Each label
prefixed with `fix` uses the public compensation setting.

```sh
work=$(mktemp -d)
unset OVERLAP_HOLD_MS
PCM="$work" node research/rooms/replay.mjs calibration source=dist > "$work/frames.tsv" 2> "$work/clips.tsv"
modes='baseline back nearB both fixback fixnearB fixboth loud fixloud'
python research/live/decode.py "$work" "$CLI" "$MODEL" $modes
python research/rooms/hits.py "$work" $modes > "$work/hits.tsv"
```
