# Hydra table readiness

[Progress and open checks](https://github.com/hydra-mesh/audio-fusion/issues/2)
track the follow-up to 4ece17a. The revised build changes capture timing
and recovery. Public signal processing defaults are unchanged. The audio
experiments feed timestamped packets directly, so they bypass browser
capture and worker timing. No transcription model is loaded by the package.

| Target | Observed | Assessment |
|---|---|---|
| Quiet speaker retains ≥80% of solo matches | [Dutch and Flemish](../research/dutch/README.md) 7/13, Piper game lines 2/6, [eight readers](../research/party/README.md) 3/24 | Miss |
| Speech recall ≥98% | Dutch and eSpeak 98.77%, eight readers 92.90% | Room dependent |
| False overlap during one active voice <5% | Dutch and eSpeak 7.90%, eight readers 3.61% | Room dependent |
| Worker recovery <500 ms | [Foreground](BROWSERS.md#watchdog-under-combined-failures) 395–441 ms, longer under forced UI stalls | Foreground only |
| p95 below 3 ms for a 20 ms hop | [Eight-hour simulation](../diagnostics/README.md#eight-hour-speech-and-24-hour-clock-probes) 0.416 ms, some larger tables above 3 ms under stress | Workload dependent |
| Bounded queues, stable memory | Peak 9 blocks on both long probes, RSS continued growing slowly after warmup | Queue bound observed, long-term memory unproven |
| CPU fallback and controlled errors | 34 Node tests and 94 fault checks in each of three engines passed | Tested cases only |

The [filter comparison](../research/methods/README.md) found a promising
hybrid in the low-gain room. It requires two fixed tracks and a quiet
initial interval. The [browser neural experiment](../research/browser/README.md)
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
