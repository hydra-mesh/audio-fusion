# Browser separation cost

The [offline SepFormer comparison](../neural/README.md) runs its
106,063,776-byte ONNX graph in the native CPU runtime. Here the same
verified graph runs in a real headless Chromium page via
[ONNX Runtime Web 1.23.2](https://www.npmjs.com/package/onnxruntime-web/v/1.23.2)
(MIT). The experiment loads the WASM bundle and explicitly requests
[one thread](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html)
without cross-origin isolation. The SIMD WASM file alone adds 11,905,541
bytes on disk. Neither weights nor runtime are included in AudioFusion.

## Findings

In the [scored run](results.txt), session setup took 8.515 s. The first
one-second input took 29.620 s, and the six-second take took 190.885 s
(31.8 seconds per second of audio). An earlier unscored smoke test
with the same inputs took 2.8, 13.8 and 116.9 s respectively. Both
runs shared a Linux CPU with other benchmarks, with an affinity limit
of one logical CPU. These are wall times under contention. Even the
faster run missed real-time throughput by a wide margin. Chromium 141
exposed navigator.gpu, but requestAdapter() returned null. No hardware
acceleration claim is possible here.

| Pair 3 | A / 6 | Quiet B / 5 | B matches |
|---|---:|---:|---|
| [Live split](../spatial/results.txt) | 3 | 2 | check my |
| [Native SepFormer](../neural/results.txt) | 0 | 1 | my |
| Chromium WASM SepFormer | 0 | 1 | my |

The two SepFormer transcripts matched exactly on this take. One
synthetic pair cannot determine general accuracy. SepFormer gets a mono
mix while the live processor uses both microphones. Given the cost,
the measured results do not support adding this graph to the browser
package. The AudioFusion CPU path works independently of WASM.

## Workload

[check.py](check.py) regenerates pair 3 of the [table study](../table/README.md)
including the same noise seed and device responses. Both recordings are
sent through the public equal mixer. [sepformer.mjs](sepformer.mjs)
serves just the local graph, mono mixture and WASM runtime assets on a
temporary loopback port. Chromium checks for WebGPU, requests an adapter,
loads the graph and runs one second for warm-up followed by the full
six-second take. Each invocation must return two finite estimates with
the expected frame count. Timings cover session creation and inference,
excluding page startup, output transfer to Node and transcription.

After the browser closes, the [native study's scorer](../neural/compare.py)
assigns the outputs by microphone correlation and peak-normalizes each
to 0.95. Whisper tiny.en runs externally in exactly the same greedy mode.
The first second mostly contains background and is used only for timing.
No clean references guide separation. See the native study for graph
provenance and links to training data terms.

## Reproduce

Use the [neural setup](../neural/README.md#repeat) including the model,
Python dependencies, Node 24, corpus, build and verified decoder. Then
run from the repository root with Playwright 1.56.1 and Chromium installed.

```sh
npx playwright install chromium
npm install --prefix "$work/runtime" --ignore-scripts --save-exact onnxruntime-web@1.23.2
export OPENBLAS_NUM_THREADS=1
python -B -m research.browser.check "$corpus" \
  --ort "$work/runtime/node_modules/onnxruntime-web/dist" \
  --graph "$work/sepformer.onnx" \
  --decode "$work/build/bin/whisper-cli" "$work/tiny.bin"
```
