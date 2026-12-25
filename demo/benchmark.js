import {createAudioFusion} from './dist/index.js'

const rate = 16000
const length = rate * 8
const tone = (hz, t) => Math.sin(2 * Math.PI * hz * t)
const loud = t => t < 6 ? .42 * tone(300,t) * (.6 + .4 * tone(3,t)) : 0
const quiet = t => t > 2 ? .14 * tone(700,t) * (.6 + .4 * tone(4,t)) : 0

function fixture() {
  let seed = 193
  const rand = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 2**32
  const packets = []
  for (const id of ['left','right']) {
    const period = 20 / (id === 'left' ? 1.0001 : .9999)
    for (let seq = 0; seq < 400; seq++) {
      const time = period * seq
      const pcm = Float32Array.from({length:320}, (_, i) => {
        const t = (time + i * period / 320) / 1000
        return (id === 'left' ? loud(t) + .21 * quiet(t-.003) : quiet(t) + .16 * loud(t-.002)) + .05 * (rand() - .5)
      })
      if (rand() > .02) packets.push({id, seq, time, pcm, arrival:time + 22 + rand()*72})
    }
  }
  return packets.sort((a,b) => a.arrival - b.arrival)
}

function evaluate(mode, packets) {
  const engine = createAudioFusion({mode, latencyMs:160})
  engine.addSource('left',rate)
  engine.addSource('right',rate)
  const output = new Float32Array(length)
  const costs = []
  let next = 0
  for (let now = 0; now < 8160; now += 20) {
    const start = performance.now()
    while (packets[next]?.arrival <= now) engine.pushFrame(packets[next++])
    const frame = engine.pull(now)
    costs.push(performance.now()-start)
    if (now >= 160) output.set(frame, (now-160)*16)
  }
  engine.stop()
  let x=0, y=0, ref=0, peak=0
  for (let i=0; i<length; i++) {
    peak = Math.max(peak, Math.abs(output[i]))
    if (i>=rate*2 && i<rate*6) {
      const phase = 2*Math.PI*700*i/rate
      x += output[i]*Math.sin(phase)
      y += output[i]*Math.cos(phase)
      ref += quiet(i/rate)*Math.sin(phase)
    }
  }
  if (!(peak>0)) throw new Error('Empty output')
  const quietDb = 20*Math.log10(Math.max(1e-8, Math.hypot(x,y)/ref))
  const p95ms = costs.sort((a,b)=>a-b)[Math.ceil(.95*costs.length)-1]
  return {output, metrics:{mode, quietDb, peak, p95ms, rtf: costs.reduce((a,b)=>a+b)/8160}}
}

self.onmessage = () => {
  const packets = fixture()
  const runs = ['naive','equal','adaptive'].map(mode => evaluate(mode, packets))
  self.postMessage({metrics:runs.map(r=>r.metrics), a:runs[0].output, b:runs[1].output})
}
