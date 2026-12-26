# Audio Fusion

Combine timestamped microphone streams from independent devices into 16 kHz mono PCM in a browser. The ESM library includes a CPU mixer, an optional module worker and an AudioWorklet capture adapter. It has no production dependencies.

**Experimental.** For noise reduction and optional overlap separation use [the speech API](#audio-for-transcription). The original mixer can retain simultaneous signals. Whisper missed quiet words during overlap, and adaptive gains can introduce additional recognition errors. This is not a guarantee of table-wide intelligibility. No physical phone or laptop microphone has been validated here.

[Open the benchmark and room demo](https://hydra-mesh.github.io/audio-fusion/) · [Words retained per speaker](docs/OVERLAP.md) · [Browser comparisons](docs/CANDIDATES.md) · [Review and two-laptop test](docs/REVIEW.md)

[Hydra readiness and field checklist](docs/READINESS.md) · [Dutch and Flemish results](research/dutch/README.md) · [Virtual game tables](research/party/README.md)

## Install

Use Git and npm. The pinned revision ships JS and TypeScript declarations. No native build or registry release is required.

```sh
npm install git+https://github.com/hydra-mesh/audio-fusion.git#b0d42220702e743ddea7a662a4e503a04c51381b
```

## Feed PCM in JavaScript or TypeScript

```js
import { createAudioFusion } from '@hydra-mesh/audio-fusion'

const mix = createAudioFusion({ latencyMs: 160, mode: 'equal' })
mix.addSource('north', 48000)
mix.addSource('south', 16000)
for (let seq = 0; seq < 50; seq++) {
  for (const [id, rate, hz] of [['north',48000,300], ['south',16000,700]]) {
    const pcm = Float32Array.from({ length: Number(rate)/50 },
      (_, i) => 0.1 * Math.sin(2 * Math.PI * Number(hz) * i / Number(rate)))
    mix.pushFrame({ id: String(id), seq, time: seq * 20, pcm })
  }
  const mono = mix.pull(seq * 20 + 160)
  console.log(mono.length, mix.getStats())
}
mix.removeSource('south')
mix.stop()
```

In a streaming application enqueue packets as they arrive. Pull every 20 ms on the mixer clock, including when a peer is silent. The example advances virtual time. Each pull returns 320 float samples starting at the requested time minus the latency. For signed PCM16 use `Int16Array.from(mono, x => Math.round(x * 32767))`.

## Audio for transcription

Use `createSpeechFusion()` for a cleaned mono mix, or set `output` to
`'separated'` to receive two simultaneous estimates during detected overlap.
Both take the same source IDs, rates and timestamped packets as the example
above. Pull once per 20 ms, even through silence. The analysis adds 20 ms to
the configured buffer. One extra pull drains the final block.

```js
import { createSpeechFusion } from '@hydra-mesh/audio-fusion'

const audio = createSpeechFusion({ output: 'separated', latencyMs: 160 })
audio.addSource('dm-seat', 16000)
audio.addSource('window-seat', 16000)
// Feed both via audio.pushFrame({ id, seq, time, pcm }) as above.
const block = audio.pull(180)
for (const { focus, pcm } of block.channels) {
  console.log(block.time, focus, block.speech, block.overlap, pcm.length)
}
audio.stop()
```

All channels in a block share a start time in milliseconds and contain 320
16 kHz Float32 samples. A single mix has `focus: null`. A split identifies
each estimate by the microphone it emphasizes. **A microphone ID is not a
speaker identity.** Preserve timestamps and focus when queuing work. Two
similar microphone placements may yield only one stream. Keep consuming
audio across detection changes, as speech flags can miss quiet sounds.

With separated output you can try `separation: 'hybrid'` for low-level
inputs. The [paired replay](research/live) found more quiet words, while
the [game scene](research/tabletop) favored the default mask. Hybrid can
mistake reflections for another speaker. Both filters run on CPU.

For live delivery use `createLiveSpeechFusion({output:'mixed', onBlock, onError})`.
It accepts the same methods as the original worker. If the worker fails, the speech driver reports the failure and continues on the main thread. In-flight audio can be lost. Transports such as
peer-network supply frames and map clocks outside the library. No network
connection or transcription model is started. See the [signal path and
limits](docs/SPEECH.md), [table tests](research/table/README.md) and [separation comparisons](research/spatial/README.md).

## Capture from a Start button

Call this function directly from a click handler in a secure context. Bind the returned function to Stop. For cancellation while waiting for permission, pass an AbortSignal as the second argument to capture, as in [the demo](demo/app.js). The worker emits silence while awaiting input. The example computes a level for each 20 ms block without storing audio.

```js
import { capture, createLiveFusion } from '@hydra-mesh/audio-fusion'

export let rms = 0
export async function start() {
  const mixer = createLiveFusion({
    onAudioFrame(pcm) {
      rms = Math.sqrt(pcm.reduce((sum, x) => sum + x*x, 0) / pcm.length)
    },
    onError: console.error
  })
  let added = false
  try {
    const release = await capture(frame => {
      if (!added) mixer.addSource('here', frame.sampleRate)
      added = true
      mixer.pushFrame({ ...frame, id: 'here' })
    }, undefined, error => {
      console.error(error)
      if (!(error instanceof RangeError)) mixer.stop()
    })
    return () => { release(); mixer.stop() }
  } catch (error) {
    mixer.stop()
    throw error
  }
}
```

No mic recording, automatic monitoring, networking or transcription is built into the core. Keep all JS files in dist together on the same origin when serving directly. Bundlers must preserve the module-relative worker and worklet URLs. See [the demo](demo/README.md) for the peer-network adapter, service exposure and local relay checks.

## Develop

```sh
npm ci
npm ci --prefix demo
npm run site
npm test
node diagnostics/long.mjs
python3 -m http.server 3081 --bind 127.0.0.1 -d site
```

Tested with Node 24 on Linux. See [API and timing](docs/IMPLEMENTATION-NOTES.md), [timing checks](diagnostics/README.md), [fuzzing and failure recovery](diagnostics/README.md#fault-injection-and-fuzzing), [browser checks](docs/BROWSERS.md) and [the archived assignment](docs/ORIGINAL-ASSIGNMENT.md). No open-source license grant has been made for this repository. Check permissions before redistribution. Experimental code and demo dependencies have separate terms.
