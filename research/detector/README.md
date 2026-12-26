# Speech and overlap flags on central recordings

Run from the repository root with Node 24 after `npm ci` and `npm run build`.

```sh
node research/detector/check.mjs
```

The runner compares `separated` with the default mask and opt-in hybrid on
the same input through the public API. It also accepts build directories
such as `old/dist dist=hybrid`. Both corpora load offline from the pinned
`@hydra-mesh/benchmark-data` development dependency.

* Development uses the first two NL/EN pairs from `fleurs-smoke`. Check uses
  the remaining two pairs. The separate [live replay](../live) also uses
  these clips, so the numbers describe these scenes only.
* Hall uses the two `fleurs-dutch` clips with roles exchanged on the second
  take. Four virtual microphones receive different echoes and frequency
  responses. This challenges the detector with multiple views of one voice.
* Alternate uses four microphones with different gains, delays, filtering and noise seed. It pairs recordings within each language from the smoke set. It helped select the final guard, so this is a regression case rather than independent validation.
* The soft and loud dry signals target RMS 0.025 and 0.065. Near starts them
  40 ms apart. Staggered starts them 1.6 s apart with more bleed and noise.
  Solo keeps just the soft signal. Noise uses deterministic hiss and a
  73 Hz tone. Noise sequences reuse the same seed across scenes.

A dry source counts as active above 0.006 RMS per 20 ms frame, as in the
party test. Quiet syllables and recorded background can cross this threshold
in either direction. A speech flag can extend into pauses because of the
detector hold. Overlap recall counts any split, even a wrong microphone pair.
For speaker word retention and focus, see the [live replay](../live).

## Measured counts

The table pools near and staggered for overlap and false splits. Speech
counts also include solo. The last column isolates false splits during
active frames of solo takes. Lower is better for inactive and false columns.

| Group | Separator | Speech / active | Speech / inactive | Split / both | False / one in pair takes | False / solo |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Development | Mask | 1903/2226 | 110/713 | 429/600 | 91/1258 | 0/368 |
| Development | Hybrid | 2182/2226 | 107/713 | 481/600 | 97/1258 | 0/368 |
| Check | Mask | 2419/2467 | 249/1083 | 750/910 | 199/910 | 0/647 |
| Check | Hybrid | 2434/2467 | 226/1083 | 782/910 | 214/910 | 0/647 |
| Hall | Mask | 851/877 | 93/779 | 130/249 | 28/416 | 0/212 |
| Hall | Hybrid | 873/877 | 80/779 | 134/249 | 28/416 | 6/212 |
| Alternate | Mask | 4260/4538 | 341/1761 | 767/1531 | 120/2058 | 0/949 |
| Alternate | Hybrid | 4481/4538 | 353/1761 | 891/1531 | 144/2058 | 4/949 |

Both modes returned zero speech flags across 3,833 noise-only frames.
The near and staggered breakdown is in [counts.txt](counts.txt).

The latest hybrid changes raise speech recall from 1908 to 2182 in
Development. With at least three voiced microphones, a split cannot start
if every microphone correlates above 0.70 with the strongest and the weakest
has at least a quarter of its residual energy. This reduces alternate solo
false splits from 53 to 4 while keeping 891 overlap hits. See the [room
tests](../rooms) for harder noise and overlap cases.

## Earlier filtered-copy check at c013f25

To include the subsequent tuning, compare the current build against 176fd4a.
The new runner exercises both versions on identical inputs.

```sh
previous=$(mktemp -d)
git archive 176fd4a dist package.json | tar -xf - -C "$previous"
node research/detector/check.mjs "$previous/dist=hybrid" dist=hybrid
```

With the same 134/249 hall overlap hits, false splits during single-active
frames in paired takes fell from 59 to 28 of 416. Isolated soft speech fell
from 34 to 6 false splits in 212 frames. Checking filtered copies during
an active split also lost three overlap hits in Alternate. Checking only at
onset kept all 891 previous hits there. Alternate still had 53 false solo splits at c013f25. The default mask is safer for a single voice in these scenes.

The [live replay](../live) produced byte-identical hybrid audio and
routing flags on all four cases, including the solo controls. There is
no measured improvement in recognized words from this guard.

## Rejected detector experiments

These are exploratory measurements on the same scenes. The experiments
used temporary builds with unchanged speech hold and pitch thresholds.

* Without the hybrid input gain, lowering the residual floor from 9 to 1.5,
  accepting spectral dominance scores above 0.13 at correlation below 0.55
  and advancing the overlap hold three hops when correlation exceeds 0.72
  and dominance falls below 0.03 gave 779/910 check and 166/249 hall overlap
  hits. Hall solo stayed at 0/212. On the separate low-level three-mic
  replay, Dutch overlap recall reached only 53/136.
* Combining those detector changes with a softer gain cap of 2.5 and target
  0.065 reached 790/910 check and 166/249 hall overlap hits, with 27/212
  false hall solo splits. Dutch three-mic overlap rose to 114/136.
* With the full gain, requiring two consecutive candidates before opening
  a split, a secondary energy above 5% of the strongest, the original floor
  of 9, the same dominance relaxation and four-hop release reduced hall solo
  false splits to 9/212. Check overlap fell to 665/910 and hall to 122/249.

These tradeoffs leave room for better echo discrimination. The experiment
does not establish performance on physical devices or in unseen rooms.
