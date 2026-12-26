import {createSpeechFusion} from '../dist/index.js'
import assert from 'node:assert/strict'
import {cpus} from 'node:os'

// Rotate between solo speech-like harmonics, overlap, an absent mic and silence.
const seconds=Number(process.argv[2]??3600)
assert.ok(Number.isInteger(seconds) && seconds>10)
const mode=process.argv[3]??'separated'
const mixer=createSpeechFusion({output:mode})
const rates=[48000,44100,16000,16000]
const periods=[20.002,19.998,20,20]
const next=[0,0,0,0]
const packets=rates.map((rate,i)=>Array.from({length:4},(_,phase)=>
  Float32Array.from({length:rate/50},(_,j)=>{
    const t=j/rate
    const a=phase<2 ? .18*Math.sin(600*Math.PI*t)+.06*Math.sin(1200*Math.PI*t) : 0
    const b=phase===1 || phase===2 ? .14*Math.sin(1400*Math.PI*t)+.04*Math.sin(2800*Math.PI*t) : 0
    return a*[1,.16,.4,.7][i]+b*[.2,1,.6,.35][i]
  })))
for(const [i,rate] of rates.entries())mixer.addSource(String(i),rate)
let peak=0,splits=0,returns=0,active=true
const times=new Float64Array(seconds*50-500)
const start=performance.now()
for(let tick=0;tick<seconds*50;tick++){
  const now=tick*20+160
  const t=performance.now()
  if(tick%1000===500){mixer.removeSource('1');active=false}
  if(tick%1000===600){mixer.addSource('1',rates[1]);active=true;returns++}
  for(let i=0;i<4;i++){
    while((next[i]+1)*periods[i]<=now){
      const seq=next[i]++,time=seq*periods[i]
      if(i===1&&!active)continue
      const phase=Math.floor(time/1000)%4
      mixer.pushFrame({id:String(i),seq,time,pcm:packets[i][phase]})
    }
  }
  const block=mixer.pull(now)
  if(tick>=500)times[tick-500]=performance.now()-t
  assert.equal(block.time,tick*20-20)
  assert.equal(block.channels.length,block.overlap && mode==='separated'?2:1)
  if(block.channels.length===2)splits++
  for(const {focus,pcm} of block.channels){
    assert.ok(active || focus!=='1')
    assert.ok(pcm.length===320 && pcm.every(x=>Math.abs(x)<=1))
  }
  if(tick%200===80 && active){
    assert.ok(block.speech)
    if(mode==='separated')assert.ok(block.overlap)
  }
  for(const s of mixer.getStats())peak=Math.max(peak,s.buffered)
}
const wall=(performance.now()-start)/1000
times.sort()
console.log({node:process.version,cpu:cpus()[0].model,mode,seconds,wall,
  p95Ms:times[Math.ceil(.95*times.length)-1],maxMs:times.at(-1),peak,splits,returns})
assert.ok(peak<=12)
mixer.stop()
assert.deepEqual(mixer.getStats(),[])
