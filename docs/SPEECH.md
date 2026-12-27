# Speech processing

The [speech API](../README.md#audio-for-transcription) adds a CPU-only processor
to the existing [packet clock and sample converter](IMPLEMENTATION-NOTES.md).
`createAudioFusion` and `createLiveFusion` keep their original return types.
No aligned microphone output is exposed.

| Option | Default | Meaning |
|---|---|---|
| output | mixed | One enhanced channel, or separated for two estimates during overlap |
| separation | mask | Default crosstalk filter or experimental `hybrid` for `output: 'separated'` only |
| latencyMs | 160 | Playout buffer from 0 to 2000 ms, plus a fixed 20 ms analysis delay |
| suppression | 0.8 | 0 to 1, spectral noise and tail attenuation strength. Independent of the low cut |
| dominance | 3 | 1 to 16, minimum power ratio for a frequency bin to count as evidence for one seat |
| inputGainDb | {} | Optional fixed correction per microphone ID, −18 to +18 dB, before conversion and speech analysis |
| highpassHz | 93.75 | Low-cut knee from 0 to 300 Hz. Zero disables the low cut. Higher values reduce hum and may attenuate low voices |
| overlapHoldMs | 340 | Maximum pair hold from 0 to 1000 ms in steps of 20 ms after evidence fades. Zero releases immediately |
| hybridMaxGain | 4 | Maximum shared input amplitude multiplier from 1 to 4. Set to 1 to disable this boost |
| hybridPowerLimit | 2 | Per-bin output power cap from 1 to 4 times the local cleaned power. 1 allows no extra headroom and 2 allows about 3 dB |

## Matching microphone sensitivity

Before the session, place the microphones together at equal distance and
orientation to a steady shared broadband source. Record the same interval
on each device. Use at least one second of synchronized mono 16 kHz Float32
PCM. Keep device gain fixed and avoid clipping or automatic gain changes.
Choose one reference device. For each other microphone, pass the reference
first and its own recording second.

```js
import { createSpeechFusion, estimateInputGainDb } from '@hydra-mesh/audio-fusion'

const trim = estimateInputGainDb(referenceClip, phoneClip)
const audio = createSpeechFusion({
  output: 'separated', separation: 'hybrid', inputGainDb: { phone: trim }
})
audio.addSource('reference', 48000)
audio.addSource('phone', 44100)
```

The estimator runs once outside the live callback. It checks up to 200
evenly spaced 20 ms frames, removes DC, searches ±5 ms of lag and takes
the median of matched power ratios in dB. At least 80% of frames must
exceed 0.8 absolute correlation and the central 80% of ratios must span
at most 2 dB. The central 80% of matched delays must span at most 2 ms. Avoid pure tones or mains hum. Invalid samples, peaks at or above 0.999, inadequate matches,
unstable levels or corrections outside ±18 dB raise RangeError. Invalid
recording types raise TypeError. Repeat a failed measurement or omit the
correction. A local noise source can pass these checks with a biased
estimate. Never estimate gain from players sitting at different distances.

The speech factories snapshot the map at creation, including for worker
recovery. Omitted devices get 0 dB. Rejoining with the same ID reapplies
the same correction. Recreate the engine after a device or gain change.
Samples clamp to ±1 before and after the correction. Positive trim can
introduce clipping and negative trim cannot restore clipped samples.
The core mixer is unchanged. See [Dutch replay results](../research/rooms/calibration.md).

## Reproducible transcription experiments

Use `resolveSpeechOptions(overrides)` before starting a trial. It returns a
fresh JSON-serializable object with every default filled in. It throws
`TypeError` on unknown enumerable string keys and `RangeError` on invalid
values. The factories retain their existing handling of extra keys.
Pass callbacks separately to the live factory. Nondefault hybrid controls
require both `output: 'separated'` and `separation: 'hybrid'`.

```js
import { createSpeechFusion, resolveSpeechOptions } from '@hydra-mesh/audio-fusion'

const settings = resolveSpeechOptions({ suppression: 0.6, highpassHz: 80 })
const trial = createSpeechFusion(settings)
// Save settings with the dataset ID, both library revisions and decoder settings.
// Feed the same timestamped packets for every trial, then drain the buffer.
trial.stop()
```

Start each trial with a new processor. For a mono recognizer compare
`suppression` and `highpassHz` first. In mixed mode `dominance` and
`overlapHoldMs` affect flags only. Changing latency on an ideal replay
can just shift playout. Use realistic arrival times to test packet loss.
When testing separated output, keep both channels on the same timeline
and score each speaker. Do not concatenate simultaneous channels. Use
`block.time` directly without subtracting the buffer or analysis delay again.
A browser hosting the ESM files needs the whole dist module graph, including
`hybrid.js` even in mixed mode.

## Output timing

The synchronous API returns `{time, speech, overlap, channels}`. The worker
calls `onBlock` with that structure and accepts optional `onStats` and
`onError` callbacks. The first call at mixer time T emits the analysis
lead-in for T minus latency minus 20 ms. Respect negative timestamps when
starting at zero. At end of input advance through the configured buffer and
one extra hop before stopping. Stats describe the input buffers, and gain
is the base mixer's input share before spectral processing.

## Signal path

For input above 16 kHz, the speech API uses a [windowed sinc filter](../research/resampling)
before the clock interpolator. It uses neighbouring packets when available,
reflects missing edges, and adds no playout delay. This can change PCM,
speech flags and routing compared with builds through 135551b.
The original core mixer retains box integration.

1. After clock recovery each microphone has a 40 ms sine window stepping
   by 20 ms. A 1024-point FFT with zero padding estimates bin power.
   Asymmetric smoothing estimates a background floor. A decaying peak
   estimates late energy. The spectral gain, low cut (default 93.75 Hz) and soft
   level attenuation reduce hum and tails. A loud initial signal has
   limited influence on the initial floor.
2. Speech-band energy, spectral concentration and periodicity from 80 to
   400 Hz trigger activity with a 180 ms hold. This is a hint. It never
   deletes a whole packet based on a speech decision.
3. Normalized correlation searches ±80 samples (5 ms) relative to the
   strongest input. Only coherent matches above 0.62 receive a phase shift
   in the mix. Magnitude weights favor the clearer arrival in each bin.
   A host must still map capture clocks into common milliseconds.
4. During speech, two energetic inputs with correlation below 0.83 and
   enough distinct dominant bins can trigger overlap. The strongest input
   and its best contrasting partner supply the two estimates. A pair
   persists up to 17 hops (340 ms) by default to bridge pauses. A stronger active
   microphone outside the pair can end that hold immediately.
   Sine-window overlap-add reconstructs the signals.
5. The pair is ordered by microphone ID. Membership can change. Outside
   overlap there is only one channel with null focus. In mixed mode the
   overlap flag remains available, and no separated channels are emitted.

### Default crosstalk reduction

When separation begins, each channel reconstructs the pending half-window
from the preceding noise-reduced spectra using the previous power ratio.
This keeps a continuing voice audible at the boundary. From then on, for
each frequency and each direction, let A be the local complex input and B
the other seat, before suppression. With p and q their respective powers,
the local share is p/(p+q). A weighted least-squares filter estimates the
complex transfer from B into A. Smooth both A times conjugate B and q with
a decay factor of 0.94 per hop and new evidence weighted by the squared
positive part of one minus twice the local share. Only B-dominated bins
train this direction. Divide the accumulated cross term by accumulated
reference power plus 0.002, limiting transfer magnitude to 0.5. Subtract
the predicted leakage, apply A's original noise gain and multiply by the
square root of the local power share after noise attenuation.
Small denominator floors protect silence.

Each new pair starts with fresh filter history, including after device
replacement and timeline jumps. Separated processing adds five 513-bin
Float64 arrays per microphone and three per active direction. There is
no added lookahead. This estimate relies on local level differences.
Movement, aggressive device gain control or a shared sound can mislead
it. See the [paired comparison](../research/spatial/README.md) for
improvements and regressions with different decoders and rooms.

The implementation needs no GPU, WASM, model download or shared memory.
Analysis scales linearly with microphone count by comparing candidates to
one reference. A device replacement or timestamp jump can interrupt analysis.
No playback reference is available for acoustic echo cancellation. Tail
reduction cannot fully remove room reflections, table impacts or laughter.
A single microphone, co-located mics, competing talkers near the same mic,
more than two voices and moving speakers are hard cases. Do not assign
character names from focus or count the flags as confirmed dialogue.

See the [simulation protocol and measurements](../research/table/README.md).

## Experimental hybrid separation

Use `createSpeechFusion({output:'separated', separation:'hybrid'})`
or supply the same options to the live driver. This changes preprocessing
even while the result is a single channel. It has no additional lookahead.
The [live comparison](../research/live) and [detector check](../research/detector)
show where the gain helps and where it triggers false splits.

- A shared peak envelope tracks the highest block RMS with a decay of 0.99
  per hop. The common gain targets 0.12 RMS and is capped by `hybridMaxGain`.
  It preserves arrival ratios while making quiet inputs easier to detect.
- With multiple inputs the speech flag uses a separate activity detector.
  It can follow faint pitch for up to six hops and extend activity for
  up to eight hops while adjacent windows retain speech-band energy.
  Sharp peaks above 24 times the mean power cannot start this activity.
  An active split always reports speech. The flag never gates the audio.
- On pitched arrivals with a voiced peer and correlation above 0.88, each
  participating microphone updates a smoothed level estimate. During a
  split the square root of the relative level scales the pair reciprocally,
  limited to 0.5–2. A coherent voice nearer one seat can bias this estimate.
- A new pair with correlation above 0.62 gets at most 100 ms of hold
  until another detection confirms the pair. This reduces false splits
  from isolated reflections. A real, brief interjection can lose its
  second channel earlier. Shorter user limits take precedence.
- With three or more inputs, a voiced third microphone correlated above
  0.6 with the main arrival can help reject a filtered copy at split onset.
  The candidate must correlate at least 0.45 with the main arrival. The main
  spectral centroid must exceed the candidate's by a factor above 1.5 and
  correlation must drop by more than 0.2 after pre-emphasis at the same lag.
  A rejected candidate does not block evaluation of other microphones.
  A second check blocks onset if every input is voiced, all correlations
  with the strongest exceed 0.70 and the weakest has at least 25% of its
  residual energy. Both checks are disabled while a pair is active.
- For each selected microphone a single complex tap predicts late energy
  from 40 ms earlier by variance-weighted recursive least squares. The
  prediction is limited to half the current magnitude. This simplifies
  the [multichannel prototype](../research/methods) to keep CPU costs low.
- Squared excess power above the tracked floors supplies spatial masks.
  Two exponentially smoothed Hermitian covariance matrices feed a Souden
  MVDR beamformer and a multichannel Wiener filter. The local mask weights
  the beamformer, its complement weights the Wiener estimate. The cleaned
  spectrum limits each output bin to twice its local cleaned power (+3 dB) by default.
- The additional pair state is 22 × 513 doubles (about 88 KiB). It is
  discarded on a change of pair, return to mono or clock discontinuity.
  Level calibration stays with each microphone until removal or reset.
  No initial silence, device metadata or speaker labels are required.

## Recovery

- Pace pulls every 20 ms. In speech mode a call less than 10 ms away from
  its expected tick snaps to that tick. Use the returned time for outputs.
  Repeated or decreasing requests throw. Gaps of 40 ms or more clear
  analysis history. Removing or reanchoring one source rebuilds the
  pending mix from the remaining devices so they keep their previous hop.
  Removing the final source discards its audio.
- The speech worker driver retains IDs and rates for recovery. If worker
  construction fails, a worker error occurs, a malformed output arrives
  or output stops, it reports the transition through onError and switches
  to the CPU mixer on the main thread. The watchdog allows two seconds
  for startup and 220 ms after delivery begins. It polls every 50 ms.
  If a poll is more than 125 ms after the previous one, the watchdog
  can grant one extra turn for queued blocks. Only another valid block
  rearms this grace period. A frozen page cannot run the fallback.
  See [browser timings and limitations](BROWSERS.md#watchdog-under-combined-failures).
  During worker operation the main thread keeps a private volatile copy of
  up to `ceil(latencyMs / 20) + 22` recent packets per input (30 at default
  latency, 115,200 PCM bytes at 48 kHz). Removal and stop release them.
  On failure the CPU driver replays recent input to rebuild the analysis
  window. It can catch up to 400 ms in a burst, without re-emitting a
  previous timestamp. Longer stalls can skip time. Missing input, clock
  drift and reset filter state can still affect samples across the switch.
  Continue sending fresh packets normally.
  The driver stays on the main thread until stopped.
- Input shape errors in the worker are reported asynchronously. Local
  fallback reports rejected submissions immediately and returns false.
  Invalid or duplicate speech source registrations throw synchronously.
  Stop releases the timer or worker. Exceptions thrown in synchronous
  output callbacks terminate delivery. The original createLiveFusion
  still requires module worker support.
- Microphone permission and a working Web Audio clock are still required
  for capture. No device is reopened without a new capture request.

## Routing to one transcription worker

Keep one timeline. Enqueue a combined block once when focus is null.
During a split, queue both estimates with the same timestamp and their
microphone IDs. Preserve the time of each chunk if recognition runs
sequentially. Do not concatenate voices or infer that a null block belongs
to the first microphone. Reject entirely silent recognition jobs. A
[control with six new readers](../research/validation/README.md) produced
“you” from digital silence. Keep adjacent audio for context and check
the actual transcript around pair changes for duplicates and omissions.
Log timestamp jumps as missing audio. An application can still miss a
quiet remark when no second estimate opens.
