# Can recent microphone levels identify the right pair?

We rejected two ways to reroute hybrid output without assigned seats.
The margin rule picked the intended microphones in **401 of 730**
overlapping frames, up from 160. Yet Whisper recovered only **2 of 33**
quiet reference words on NL2, down from 13. Correct focus IDs do not
guarantee intelligible speech. Changing the pair also changes filter
history and which frames each seat receives.

[Himawan et al. (2015)](https://www.isca-archive.org/interspeech_2015/himawan15_interspeech.html)
evaluate microphone selection using speech modulation and word errors.
[Cornell et al. (2021)](https://doi.org/10.21437/Interspeech.2021-1315)
discuss the limited correlation between signal features and recognition.
Those papers motivated measuring both outcomes. The simple causal rules
below are our own experiments.

## Three four-microphone MLS scenes

We used the [same Dutch room simulation, solo controls and word
metric](README.md#dutch-readers-in-a-furnished-room) as the
[135551b baseline](hits.tsv). Only the output pair changed. On the paired
takes all three builds flagged 457 of 730 simultaneous frames and
554 of 1,423 single-active frames. Each correct pair required both
occupied microphones during simultaneous speech.

| Rule | Correct pairs NL0 / NL1 / NL2 | A hits / 90 | A retained / solo | Quiet B hits / 85 | B retained / solo |
|---|---|---:|---:|---:|---:|
| Original hybrid | 53 / 52 / 55 | 27 | 23/48 | 34 | 29/47 |
| Vote | 125 / 139 / 99 | 35 | 31/50 | 35 | 30/50 |
| Margin | 149 / 146 / 106 | 35 | 33/54 | 21 | 20/50 |

| Two-reader take | Original A / B | Vote A / B | Margin A / B |
|---|---:|---:|---:|
| NL0 | 9 / 14 | 12 / 12 | 12 / 14 |
| NL1 | 12 / 7 | 15 / 6 | 14 / 5 |
| NL2 | 6 / 13 | 8 / 17 | 9 / 2 |

Vote lost quiet words on two of three pairs. Its aggregate quiet
retention fell from 61.7% to 60%. These are development results on
three pairs of readers in one simulated geometry.

## Gain and ordering checks

Moving the two rear channels first and reversing the near pair
(input order 2, 3, 1, 0) preserved all three margin counts after
remapping the expected IDs. Doubling phone-back samples and clamping
to ±1 changed the result substantially. The detector reported 544
simultaneous hits in that condition. We measured routing only in this
stress check.

| Correct pair / 730 | Original levels | Rear phone +6 dB |
|---|---:|---:|
| Original hybrid | 160 | 2 |
| Margin | 401 | 1 |
| Margin with energy normalization | 223 | 242 |

The extra normalization helped under gain mismatch but sacrificed 178
correct frames at nominal levels. More independent rooms and device
gains are needed before adopting an automatic ranking rule.

## Reproduction recipe

Start with separate copies of `src/speech.ts` at commit `135551b`.
In the hybrid path with at least three inputs, add a per-Spectrum
score initialized to zero. Update immediately after sorting sources
by descending residual energy. Keep the existing detector, hold
and speech flags unchanged.

1. **Vote** updates only when the highest-energy source is voiced.
   Multiply every score by 0.97 and add 0.03 to that source's score.
2. **Margin** updates every frame. Multiply all scores by 0.98.
   If the highest-energy source is voiced, add
   `0.02 * (1 - secondEnergy / firstEnergy)` to its score.
3. **Normalized margin** first tracks per-microphone power from zero
   with `mean = 0.99 * mean + 0.01 * energy`. Rank and compute the
   margin using `energy / (1 + mean)`. Keep the voicing check on the
   original energy leader.

On each split, take the two highest scores using a stable sort of the
energy-ordered sources. For both margin variants fall back to the
detector's pair if the second score is at most 0.01 or either selected
source has zero energy. Sort the two output IDs lexically before
calling the existing focus and synthesis logic. Preserve the detector's
own pair for the next hop.

Build each copy with `npm run build`. Set VOTE and MARGIN to their dist
paths. Use the same multilingual Whisper base model and CLI as in the
[fixed decoder instructions](../live/README.md#reproduce). Leave
OVERLAP_HOLD_MS unset. The original build runs from dist.

```sh
work=$(mktemp -d)
PCM="$work" node research/rooms/replay.mjs dutch baseline=dist "vote=$VOTE" "margin=$MARGIN" > "$work/frames.tsv"
python research/live/decode.py "$work" "$CLI" "$MODEL" baseline vote margin
python research/rooms/hits.py "$work" baseline vote margin
```
