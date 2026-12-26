# Speech processing

The [speech API](../README.md#audio-for-transcription) adds a CPU-only processor
to the existing [packet clock and sample converter](IMPLEMENTATION-NOTES.md).
`createAudioFusion` and `createLiveFusion` keep their original return types.
No aligned microphone output is exposed.

| Option | Default | Meaning |
|---|---|---|
| output | mixed | One enhanced channel, or separated for two estimates during overlap |
| latencyMs | 160 | Playout buffer from 0 to 2000 ms, plus a fixed 20 ms analysis delay |
| suppression | 0.8 | 0 to 1, spectral noise and tail attenuation strength. The low cut stays on at 0 |
| dominance | 3 | 1 to 16, minimum power ratio for a frequency bin to count as evidence for one seat |

The synchronous API returns `{time, speech, overlap, channels}`. The worker
calls `onBlock` with that structure and accepts optional `onStats` and
`onError` callbacks. The first call at mixer time T emits the analysis
lead-in for T minus latency minus 20 ms. Respect negative timestamps when
starting at zero. At end of input advance through the configured buffer and
one extra hop before stopping. Stats describe the input buffers, and gain
is the base mixer's input share before spectral processing.

## Signal path

1. After clock recovery each microphone has a 40 ms sine window stepping
   by 20 ms. A 1024-point FFT with zero padding estimates bin power.
   Asymmetric smoothing estimates a background floor. A decaying peak
   estimates late energy. The spectral gain, low cut near 94 Hz and soft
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
   and its best contrasting partner supply complementary power masks.
   Each mask filters its own complex spectrum. Sine-window overlap-add
   reconstructs the signals. The pair can persist for 17 hops (340 ms)
   after evidence ceases to bridge short pauses.
5. The pair is ordered by microphone ID. Membership can change. Outside
   overlap there is only one channel with null focus. In mixed mode the
   overlap flag remains available, and no separated channels are emitted.

The implementation needs no GPU, WASM, model download or shared memory.
Analysis scales linearly with microphone count by comparing candidates to
one reference. A device replacement or timestamp jump can interrupt analysis.
No playback reference is available for acoustic echo cancellation. Tail
reduction cannot fully remove room reflections, table impacts or laughter.
A single microphone, co-located mics, competing talkers near the same mic,
more than two voices and moving speakers are hard cases. Do not assign
character names from focus or count the flags as confirmed dialogue.

See the [simulation protocol and measurements](../research/table/README.md).

## Recovery

- Pace pulls every 20 ms. In speech mode a call less than 10 ms away from
  its expected tick snaps to that tick. Use the returned time for outputs.
  Repeated or decreasing requests throw. Gaps of 40 ms or more clear
  analysis history. Removing or reanchoring one source rebuilds the
  pending mix from the remaining devices so they keep their previous hop.
  Removing the final source discards its audio.
- The speech worker driver retains IDs and rates for recovery. If worker
  construction fails, a worker error occurs, a malformed output arrives
  or no output arrives for over two seconds, it reports the transition
  through onError and switches to the CPU mixer on the main thread.
  The watchdog checks every 250 ms. A blocked UI or background tab can
  delay recovery. Frames in the failed worker can be lost. Send new
  packets normally and expect possible gaps and a fresh analysis window.
  The driver stays on the main thread until stopped.
- Input shape errors in the worker are reported asynchronously. Local
  fallback reports rejected submissions immediately and returns false.
  Invalid or duplicate speech source registrations throw synchronously.
  Stop releases the timer or worker. Exceptions thrown in synchronous
  output callbacks terminate delivery. The original createLiveFusion
  still requires module worker support.
- Microphone permission and a working Web Audio clock are still required
  for capture. No device is reopened without a new capture request.
