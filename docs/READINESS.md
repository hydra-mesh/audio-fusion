# Hydra table readiness

[Progress and open checks](https://github.com/hydra-mesh/audio-fusion/issues/2)
track the follow-up to 176fd4a. Hybrid now checks for filtered copies
before opening a split with three or more inputs. Public signal processing defaults are unchanged. The audio
experiments feed timestamped packets directly, so they bypass browser
capture and worker timing. No transcription model is loaded by the package.

## Microphone sensitivity

In the [four-device calibration replay](../research/rooms/calibration.md)
a sensitivity mismatch reduced quiet hits from 34 to 12 of 85. Matching
the devices restored the original 34. This only repairs the simulated
level mismatch. Keep the uncalibrated baseline when devices cannot share
a trustworthy reference recording.

## Device input and overlap follow-up

With [synthetic high-frequency interference](../research/resampling),
word errors fell from 78 to 39 on 162 words. Clean totals stayed at 39.
[Confirming correlated pairs](../research/rooms#confirming-correlated-pairs)
reduced false overlap on AMI table microphones to 5.5%, still above the
target. [Ranking microphones by level](../research/rooms/selection.md)
sometimes increased correct routing while losing quiet words. We kept the
existing selection rule.

## Central benchmark follow-up

**Keep the default mask.** The new hybrid mode can help quiet inputs.
In [four bilingual test cases](../research/live/tuned.md) it recovered 58/79 quiet
reference words across combined takes, compared with 43/79 using the mask.
The three-microphone Dutch case still loses two of eight solo hits.
The louder voice scored 46/56 versus 38/56. Near microphones alone
scored 58/79 and 41/56. These totals include solo tails.

An earlier [Dutch game turn](../research/tabletop) went the other way. The
default mask recovered 30/42 seat A words across six variants, hybrid
25/42. Whisper missed the die result even on the isolated source.
In a [four-microphone hall](../research/detector) the hybrid detector
split 6/212 active solo blocks, down from 34/212. Another simulated room
fell from 53/949 to 4/949. The mask had zero solo splits in both tests.

The [room tests](../research/rooms) reveal a routing problem. In Dutch
two-reader takes, hybrid found 457/730 overlapping frames but selected
both near microphones in just 160. It recovered 34/85 quiet words versus
22 for mixed and 30 for mask. The louder seat scored 27/90 versus 29 and 32.
A focused microphone cannot serve as a reliable speaker ID.

| Target | Observed | Assessment |
|---|---|---|
| Quiet speaker retains ≥80% of solo matches | Hybrid 56/61 overall but NL3 6/8 and Dutch living room 29/47. Earlier [Dutch and Flemish](../research/dutch/README.md) 7/13, Piper game lines 2/6, [eight readers](../research/party/README.md) 3/24 | Miss |
| Speech recall ≥98% | Hybrid 99.3% on four clips, 68.0% on AMI array microphones, Dutch and eSpeak 98.77%, eight readers 92.90% | Room dependent |
| False overlap during one active voice <5% | Hybrid 27.0%, mask 20.3% on live replay. Dutch and eSpeak 7.90%, eight readers 3.61% | Room dependent |
| Worker recovery <500 ms | [Foreground](BROWSERS.md#bounded-replay-on-worker-failure) 278–366 ms, 806–921 ms with UI stalls | Foreground only |
| p95 below 3 ms for a 20 ms hop | [Hybrid hour](../diagnostics/runtime.md) 0.554 ms, 533/180000 ticks over 20 ms, some larger tables above 3 ms under stress | Workload dependent |
| Bounded queues, stable memory | Peak 9 blocks on both long probes, RSS continued growing slowly after warmup | Queue bound observed, long-term memory unproven |
| CPU fallback and controlled errors | 40 Node tests and 94 fault checks in each of three engines passed | Tested cases only |

The earlier [filter comparison](../research/methods/README.md) found a promising
hybrid in the low-gain room. The prototype required two fixed tracks and a quiet
initial interval. The [live option](SPEECH.md#experimental-hybrid-separation)
learns during speech and can switch pairs. The [browser neural experiment](../research/browser/README.md)
missed real time even on its faster run. The [parameter sweep](../research/party/sweep.txt)
traded more detected overlaps for many false splits. None justify replacing
the current live filter. Retention uses the intersection of exact words
matched in solo and overlapping takes at the same seat. It can be high
even if Whisper missed much of the solo reference.

## Next field check

Run the [two-laptop check](REVIEW.md#two-laptops-and-two-speakers) with
consenting speakers. Then repeat with a phone at one seat. For the speech
API use the same local input packets in both output modes, preserve time
and focus, and keep networking and recognition in the host. Record device
models, browser, mic distances, whether the page was visible and whether
OS processing changed. Use five takes per condition with the same decoder.
Keep audio local and share only aggregate counts.

Have the DM read “De draak valt Arwen aan met een vuurbal.” Ask the other
player to interrupt quietly with “Wacht, ik cast Shield!” Then use “Ik rol
zeventien, twaalf schade.” Repeat alone, overlapping, with dice and with
background music. Swap roles and move one device. Count exact hits per
person and separately check negation, name, spell, roll and damage even
when numbers are written as digits. Note missing milliseconds, duplicate
text, longest recovery and heat after a full session. A speech flag alone
cannot establish that the game event was recovered.
