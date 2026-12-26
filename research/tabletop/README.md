# A Dutch turn with English game terms

Use Node 24, Python with NumPy and the [same multilingual Whisper base
model and decoder](../live/README.md). From the repository root after
`npm ci && npm run build`, set CLI and MODEL as in that experiment.

```sh
work=$(mktemp -d)
node research/tabletop/game.mjs "$work" > "$work/activity.tsv"
python research/live/decode.py "$work" "$CLI" "$MODEL" near equal adaptive mixed mask hybrid original direct
python research/tabletop/hits.py "$work" > "$work/hits.tsv"
diff activity.tsv "$work/activity.tsv"
diff hits.tsv "$work/hits.tsv"
cat "$work"/*original*.txt "$work"/*direct*.txt
```

[Hydra's pinned fixtures](https://github.com/hydra-mesh/benchmark-data/tree/cb6391416942074370ccc34032a517dc07bd0b28)
provide ten-second scenes. The busy room has dice, a fan and a dog.
The generated controls isolate each effect, remove noise or overlap
two lines. The simulated laptop and phone use 95–7200 Hz and 180–5200 Hz
profiles and six early reflections. Seats are virtual positions.
The source words by GerardM and Dvortygirl were recorded in isolation.
See [word licenses](https://github.com/hydra-mesh/benchmark-data/blob/cb6391416942074370ccc34032a517dc07bd0b28/data/tabletop-lines/1.0.0/manifest.json)
and [noise credits](https://github.com/hydra-mesh/benchmark-data/blob/cb6391416942074370ccc34032a517dc07bd0b28/data/tabletop-noise/1.0.0/manifest.json).
Keep derived audio local. The upstream montage is CC BY-SA 3.0.

## Exact words

Seat A says “Mijn beurt”, “Ik rol met advantage” and “Achttien”.
Seat B says “Attack roll”. The [hit list](hits.tsv) checks each word
anywhere on its seat track, case-insensitively. Mono blocks count for
both seats. Overlap has no ordered transcript, so this uses the known
line vocabulary. A Dutch “rol” misheard as “roll” can accidentally
credit B. These are six treatments of the same words, without a
penalty for insertions. They cannot establish speaker identity.

| Mode | A / 42 | B / 12 | A busy / 7 | A overlap / 7 |
|---|---:|---:|---:|---:|
| Nearest microphone | 28 | 12 | 5 | 5 |
| Equal | 28 | 11 | 4 | 5 |
| Adaptive | 24 | 11 | 3 | 4 |
| Mixed | 27 | 12 | 5 | 2 |
| Separated mask | 30 | 12 | 5 | 5 |
| Separated hybrid | 25 | 12 | 3 | 5 |

Default separation led here. Hybrid lost “mijn” and “beurt” in the busy
scene. Both separated outputs recovered “mijn beurt ik rol met” in the
overlap scene and missed “advantage” and “achttien”.

**Roll value.** None of the 54 decoded room tracks contained “achttien”
or “18”. Even with the original words on the quiet schedule before room
simulation, the decoder produced “Hachting”. The isolated source word at
the same position in silence yielded “Achting”. The recognizer can miss
this value without any microphone processing. The result should be
verified with natural takes and Hydra's intended decoder before drawing
conclusions about Dutch numbers in general.

## Flags

[Activity counts](activity.tsv) use the midpoint of each 20 ms block
within the scheduled line boundaries, including pauses. The detector
caught 18 of 31 scheduled overlap blocks in both modes. During single-line
blocks it also marked 39/302 in busy and 18/302 in quiet. These counts
include hangover. They measure scheduled time, unlike the dry-energy
criterion of the live comparison.
