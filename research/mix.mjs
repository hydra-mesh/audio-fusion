import { readFileSync, writeFileSync } from 'node:fs'
import { createAudioFusion } from '../dist/index.js'

import { GtcrnProcessor, loadGtcrnModule } from '../experiments/node_modules/@sapphi-red/gtcrn-wasm/dist/index.js'

const gt = await loadGtcrnModule({
  wasmBinary: readFileSync(new URL('../experiments/node_modules/@sapphi-red/gtcrn-wasm/dist/gtcrn.wasm',import.meta.url))
})
function enhance(data) {
  const net = new GtcrnProcessor(gt)
  const frame = new Float32Array(net.frameSize)
  const result = new Float32Array(data.length)
  for (let i=0;i<data.length;i+=frame.length) {
    frame.fill(0)
    frame.set(data.subarray(i,i+frame.length))
    result.set(net.process(frame).subarray(0,data.length-i),i)
  }
  net.destroy()
  return result
}

const [directory, name] = process.argv.slice(2)
const sources = ['left','right'].map(id => ({
  id,
  data: new Float32Array(readFileSync(directory + '/' + name + '-' + id + '.raw').buffer),
  offset: id === 'left' ? 0 : 40
}))
for (const id of ['naive','equal','adaptive','pre']) {
  const mode = id === 'pre' ? 'adaptive' : id
  const inputs = id === 'pre' ? sources.map(s => ({...s,data:enhance(s.data)})) : sources
  const engine = createAudioFusion({mode, latencyMs:160})
  const output = new Float32Array(sources[0].data.length)
  for (const {id} of inputs) engine.addSource(id,16000)
  // 40 ms of additional silence at the start of the right recording.
  for (let seq=0; seq < output.length/320; seq++) {
    for (const {id,data,offset} of inputs) {
      engine.pushFrame({id,seq,time:1000+seq*20-offset,pcm:data.slice(seq*320,seq*320+320)})
    }
    if (seq >= 8) output.set(engine.pull(1000+seq*20), (seq-8)*320)
  }
  for (let seq=output.length/320-8; seq<output.length/320; seq++) {
    output.set(engine.pull(1000+(seq+8)*20),seq*320)
  }
  engine.stop()
  writeFileSync(directory+'/'+name+'-'+id+'.raw', output)
  if (id === 'adaptive') writeFileSync(directory+'/'+name+'-post.raw',enhance(output))
}
