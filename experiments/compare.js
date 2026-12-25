import { loadGtcrnModule, GtcrnProcessor } from './gt.js'
import { Rnnoise } from './rn.js'

const rate = 48000
const read = async url => (await fetch(url)).arrayBuffer()
const mean = (a,b) => a.map((v,i) => (v + b[i]) / 2)
const db = x => 10 * Math.log10(x)
const fixed = x => +x.toFixed(3)

function dot(a,b,lag=0,step=1) {
  let total = 0
  for (let i=0; i<a.length-lag; i+=step) total += a[i]*b[i+lag]
  return total
}

function score(a,b,out) {
  const clean = mean(a,b)
  // Correlate with the clean sum in a predeclared 0–40 ms delay window.
  let lag = 0, best = -Infinity
  for (let k=0; k<=1920; k++) {
    const c = dot(clean,out,k,32)
    if (c > best) { lag = k; best = c }
  }
  const aligned = out.subarray(lag)
  const ref = clean.subarray(0,aligned.length)
  const proj = dot(ref,aligned) ** 2 / dot(ref,ref)
  // Least squares estimate of the two gains accounting for stem correlation.
  const aa = dot(a,a), bb = dot(b,b), ab = dot(a,b)
  const ay = dot(a,out,lag), by = dot(b,out,lag)
  const ratio = (by*aa - ay*ab)/(ay*bb - by*ab)
  const noise = aligned.subarray(7*rate)
  return {
    lagSamples: lag,
    siSdrDb: fixed(db(proj / (dot(aligned,aligned)-proj))),
    quietRelativeDb: fixed(db(ratio**2)),
    tailRmsDbfs: fixed(db(dot(noise,noise)/noise.length)),
  }
}

export async function compare() {
  const gt = await loadGtcrnModule({ wasmBinary: await read('/gtcrn.wasm') })
  const rn = await Rnnoise.load()
  const { instance: { exports: mix } } = await WebAssembly.instantiate(await read('/mix'))
  const engine = mix.automix_create(2,rate,480)
  const ptr = mix.scratch()
  new Uint32Array(mix.memory.buffer,ptr,2).set([ptr+8,ptr+8+480*4])
  const x = new Float32Array(mix.memory.buffer,ptr+8,480)
  const y = new Float32Array(mix.memory.buffer,ptr+8+480*4,480)
  function automix(a,b) {
    const result = new Float32Array(a.length)
    for (let i=0;i<a.length;i+=480) {
      x.set(a.subarray(i,i+480))
      y.set(b.subarray(i,i+480))
      mix.automix_process(engine,ptr,2,480)
      for (let j=0;j<480;j++) result[i+j] = x[j]+y[j]
    }
    return result
  }
  function denoise(samples, isGT) {
    const model = isGT ? new GtcrnProcessor(gt,{sampleRate:rate}) : rn.createDenoiseState()
    const size = isGT ? model.frameSize : rn.frameSize
    const out = samples.slice()
    for (let i=0;i<samples.length;i+=size) {
      const frame = out.subarray(i,i+size)
      if (isGT) frame.set(model.process(frame))
      else {
        for (let j=0;j<size;j++) frame[j] *= 32768
        model.processFrame(frame)
        for (let j=0;j<size;j++) frame[j] /= 32768
      }
    }
    model.destroy()
    return out
  }
  let seed = 41
  function corrupt(stem) {
    return stem.map((v,i) => {
      seed = (Math.imul(seed,1664525)+1013904223)>>>0
      return v + 0.02*(seed/2**32-0.5) + 0.005*Math.sin(i*2*Math.PI*100/rate)
    })
  }
  function normalize(s, rms) {
    const scale = rms / Math.sqrt(dot(s,s)/s.length)
    return s.map(v => v*scale)
  }
  const a = normalize(new Float32Array(await read('/a')), 0.04)
  const b = normalize(new Float32Array(await read('/b')), 0.01)
  if (a.slice(7*rate).some(Boolean) || b.slice(7*rate).some(Boolean)) throw Error('Tail contains speech')
  const u = corrupt(a), v = corrupt(b)
  const methods = {
    mean: () => mean(u,v),
    automix: () => automix(u,v),
    gtPost: () => denoise(mean(u,v),true),
    gtPre: () => mean(denoise(u,true),denoise(v,true)),
    rnPost: () => denoise(mean(u,v),false),
    rnPre: () => mean(denoise(u,false),denoise(v,false)),
  }
  const results = {}
  for (const [method, process] of Object.entries(methods)) {
    const start = performance.now()
    const out = process()
    const rtf = fixed((performance.now()-start)/8000)
    if (!out.every(Number.isFinite) || !out.some(Boolean)) throw Error(method)
    results[method] = { rtf, ...score(a,b,out) }
  }
  mix.automix_destroy(engine)
  return { gpu: !!navigator.gpu, sab: typeof SharedArrayBuffer !== 'undefined', results }
}
