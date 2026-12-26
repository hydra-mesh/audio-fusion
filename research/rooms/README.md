# Can we trust the second channel?

**Keep hybrid opt-in.** In a four-device Dutch living room it recovered
more quiet words than mixed or mask, but lost louder words against both.
It picked the intended pair in just 160/730 overlapping frames. Treat
focus as a microphone ID. Even a cleanly separated voice can reach the
wrong seat. Do not discard audio based on the speech flag.

We compared [c013f25](https://github.com/hydra-mesh/audio-fusion/commit/c013f252c4052f414603753e33537fe16cabc36e)
with the revised hybrid on the same samples. We used these scenes, including
the AMI evaluation clips, while selecting settings. The results describe
these recordings only. [A separate replay](../live/tuned.md) lists the
filter alternatives, signal distortion and word tradeoffs on FLEURS.

## Dutch readers in a furnished room

Three pairs of different MLS readers each give two solo takes and a
two-reader take. A starts at zero at 0.065 RMS, B at 500 ms at 0.032 RMS.
We apply the two seat paths from the central DTU room simulation with
laptop and phone profiles near the readers and at the back. These are
read books and simulated devices. There is no added noise in this test.

| Full two-reader take | A hits / 90 | Quiet B hits / 85 | B hits retained from that method's solo takes |
|---|---:|---:|---:|
| Near mic per seat | 51 | 31 | 28/54 |
| Mixed | 29 | 22 | 21/55 |
| Separated mask | 32 | 30 | 26/47 |
| Hybrid before | 23 | 34 | 29/46 |
| Hybrid after | 27 | 34 | 29/47 |

[Word counts and positions](hits.tsv) include dry, level-matched and
padded dry controls. We case-fold, tokenize and exclude every word type
shared between the two references. Each exact match consumes one occurrence.
Retained positions count from one in the original token list, using earliest
occurrences for repeats. This score includes solo tails, ignores word order
and cannot penalize invented words. It is not WER. All methods use the
same multilingual Whisper base model and decoder. Each seat receives mono
blocks and its own focused blocks, with silence when another mic is chosen.
Mixed audio is scored against both references.

| Pair | A before → after | B before → after | B retained after | B retained positions |
|---|---:|---:|---:|---|
| nl0 | 8 → 9 | 14 → 14 | 14/16 | 8,9,10,14,16,20,21,22,23,24,25,27,28,29 |
| nl1 | 12 → 12 | 7 → 7 | 4/13 | 1,6,20,27 |
| nl2 | 3 → 6 | 13 → 13 | 11/18 | 1,2,8,11,20,29,30,32,34,35,38 |

The new common-arrival check at correlation above 0.70 costs four A solo
hits on nl1 (24 → 20). In a temporary build, lowering that threshold to
0.60 erased all seven B hits in the combined take with either projection
limit. Changing the power limit alone kept all seven. We rejected 0.60.

[Frame counts](dutch.tsv) use dry 20 ms RMS above 20% of each reader's
own RMS. In the paired takes hybrid speech recall rose from 2084 to
2110/2153. Flags outside active speech rose from 152 to 158/405. False
overlap fell from 559 to 554/1423. Of 730 overlapping frames, 457 flagged
overlap and 160 selected both near mics in both builds. In solo takes
1207/2883 active frames still triggered a split, down from 1214.
The next priority is stable seat selection across reverberant copies.

## Real simultaneous microphones

[AMI results](ami.tsv) cover the same 16 solo and eight overlap excerpts
from three English design meetings, once on Array1-01 and Array1-05 and
once on two headsets. No input normalization. Count distinct speakers
with an annotated word at the emitted block midpoint. Gaps can contain
sound and the detector can hold through a pause. No transcription score
is inferred from these labels.

| Hybrid | Speech / 7130 before → after | Flags outside words / 444 | Overlap / 376 | False overlap / 6754 |
|---|---:|---:|---:|---:|
| Table array | 4324 → 4850 | 81 → 119 | 62 → 62 | 444 → 444 |
| Headsets | 5555 → 5515 | 110 → 97 | 167 → 167 | 158 → 158 |

The table array gains 526 active frames at the cost of 38 more flags in
word gaps. The headsets lose 40 active frames. Neither reaches 98%.
Overlap detection still misses most simultaneous speech on both recordings.

## Tabletop sounds

The [game scene](game.tsv) replays four simulated devices together.
We use scheduled line bounds, including pauses within lines. No two lines
overlap. In quiet, hybrid speech hits fell from 276 to 272/302, with
6 → 4/238 flags outside lines. With fan, dog and dice, hits fell from
267 to 263/302 and flags outside lines rose from 60 to 99/238. False
overlap stayed at 105 and 98/302 respectively. The benefit in isolated
noise does not carry over to the busy game.

[Noise only](noise.tsv) tests three RMS levels per source before summing
and clipping. Single sounds use two offset microphones, combinations use
four with different gains and delays. Across levels, false speech fell
from 173 to 66/2550 frames on single sounds and 570 to 353/5250 on
combinations. Dice improved from 143 to 32 triggers, fan stayed at zero,
dog rose from 30 to 34 and fan plus dog from 30 to 37. No false overlap.
These counts measure flags only. They do not measure audible noise reduction.

## Reproduce from the project root

Use Node 24, Python 3.10+ and the [pinned decoder](../live/README.md#reproduce).
The first AMI and MLS runs download large verified sources. Keep local
PCM, references and transcripts outside the repository.

```bash
set -eu
npm ci
npm run build
work=$(mktemp -d)
git archive c013f25 dist package.json | tar -x -C "$work"
for suite in ami game; do
  node research/rooms/replay.mjs "$suite" before="$work/dist" after=dist > "$work/$suite.tsv"
done
node research/rooms/noise.mjs before="$work/dist" after=dist > "$work/noise.tsv"
PCM="$work" node research/rooms/replay.mjs dutch before="$work/dist" after=dist mask=dist mixed=dist > "$work/dutch.tsv"
python3 research/live/decode.py "$work" "$CLI" "$MODEL" dry norm near mixed mask before after
python3 research/rooms/hits.py "$work" dry norm near mixed mask before after > "$work/hits.tsv"
```

All replays check the emitted timeline, including the final drain hop.
The last input packet is zero padded. In frame tables, split counts refer
to the overlap flag even in mixed mode. Only interpret correctPair as
seat selection for the Dutch four-device separated takes. The offline
detector CI checks the current noise counts without AMI, MLS or Whisper.

Sources and licenses are listed in [Hydra benchmark-data](https://github.com/hydra-mesh/benchmark-data/tree/2fc3d643261e7835da21d7cbfc4891881de9523f).
AMI Consortium (Carletta et al.), Multilingual LibriSpeech (Pratap et al.,
Facebook and LibriVox) and [DTU room responses](https://doi.org/10.11583/DTU.9746324.v1)
(Axel Ahrens and Kasper Duemose Lund) use CC BY 4.0. The tabletop
lines from GerardM and Dvortygirl use CC BY-SA 3.0. The central manifests
credit the individual tabletop noise sources.

## Runtime check

A local accelerated 600-second hybrid session recovered all nine rejoins,
with a peak of nine buffered packets, p95 1.12 ms and six calls over 20 ms.
The eight-second browser worker termination test during concurrent replays
caught a WebKit timestamp gap after fallback (signal returned in 396 ms).
Chromium and Firefox had zero gaps. A 12-second repeat had no gaps on any
engine, including WebKit (317 ms). The intermittent gap remains open.

```sh
node --expose-gc diagnostics/session.mjs 600 hybrid
# Serve npm run site output at this local URL before testing
node diagnostics/browser-load.mjs 12 http://127.0.0.1:3081/ hybrid
```

## Overlap hold

The same default settings as 63bf55b produced identical timestamps, flags,
ordered focus IDs and PCM bytes across all 48 AMI excerpts and both game
scenes in mixed, mask and hybrid (150 runs, 48,684 emitted time blocks
excluding pre-roll). Changing only the hybrid hold gave these frame counts.

| Hold | Game false / 604 | Array false / 6754 | Array hits / 376 | Headset false / 6754 | Headset hits / 376 |
|---|---:|---:|---:|---:|---:|
| 340 ms (default) | 203 | 444 | 62 | 158 | 167 |
| 100 ms | 177 | 173 | 36 | 48 | 103 |
| 0 ms | 91 | 42 | 10 | 10 | 40 |

Shortening the hold reduces false splits but loses true overlap on AMI.
The game alone cannot measure that cost. These are detector results.
Measure words per speaker with a fixed decoder before choosing a setting.

```sh
for ms in 340 100 0; do
  for suite in game ami; do
    OVERLAP_HOLD_MS=$ms node research/rooms/replay.mjs "$suite" "hold$ms=dist" > "$work/$suite-$ms.tsv"
  done
done
```

## Confirming correlated pairs

We tested a short initial hold for hybrid inspired by the
[duration-dependent hold in WebRTC VAD](https://github.com/wiseman/py-webrtcvad/blob/master/cbits/webrtc/common_audio/vad/vad_core.c#L470-L488).
If a new pair correlates above 0.62, a second detection during the initial
hold is required to use the full duration. Until then the maximum is
100 ms or the configured limit, whichever is shorter. This is a causal
heuristic. A genuine short interjection may lose its split earlier.
We selected 100 ms on these scenes after exploring 0, 40 and 160 ms.

Compared with 135551b at default settings, AMI array false splits fell
from 444 to 372/6754 (5.5%) and overlap hits stayed at 62/376. Headsets
stayed at 158/6754 false splits and 167/376 hits. Speech recall remained
4850 and 5515/7130 respectively. Game counts were unchanged.
On the Dutch four-device paired takes, false splits moved from 554
to 553/1423. Hits stayed at 457/730 with 160 correct pairs.
Quiet B still got 34/85 words. In nl2 B retained position 28 instead
of 8. The bilingual live comparison kept all combined word counts.
On its NL3 A solo control we lost position 11 (4 → 3 solo hits).
Only byte-identical PCM reused transcript files.

Repeat the room commands above using 135551b for the archived build.
The older before/after TSVs and hold sweep describe the original tuning
through 135551b. For a separate experiment that improved pair selection
but lost quiet speech, see [microphone ranking](selection.md).
