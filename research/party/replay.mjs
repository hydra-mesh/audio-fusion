import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createAudioFusion,createSpeechFusion} from '../../dist/index.js'
import assert from 'node:assert/strict'

const root=process.argv[2]
const {count,paths}=JSON.parse(readFileSync(join(root,'plan.json')))
const inputs=Array.from({length:count},(_,i)=>
  new Float32Array(Uint8Array.from(readFileSync(join(root,i+'.raw'))).buffer))
const n=inputs[0].length
assert.ok(n%320===0 && inputs.every(x=>x.length===n))
for(const [name,opts] of Object.entries(paths)){
  const simple='mode' in opts
  const mixer=simple?createAudioFusion(opts):createSpeechFusion(opts)
  const width=opts.output==='separated'?count:1
  const tracks=Array.from({length:width},()=>new Float32Array(n))
  const flags=new Uint8Array(n/320)
  const times=[]
  inputs.forEach((_,i)=>mixer.addSource(String(i),16000))
  for(let seq=0;seq<n/320+8+Number(!simple);seq++){
    const start=performance.now()
    if(seq<n/320)inputs.forEach((x,i)=>mixer.pushFrame({
      id:String(i),seq,time:20*seq,pcm:x.subarray(seq*320,seq*320+320)
    }))
    if(seq<8)continue
    const block=mixer.pull(seq*20)
    times.push(performance.now()-start)
    if(simple){tracks[0].set(block,(seq-8)*320);continue}
    assert.equal(block.time,(seq-9)*20)
    if(seq===8)continue
    flags[seq-9]=Number(block.speech)+2*Number(block.overlap)
    for(const {focus,pcm} of block.channels){
      // Score one fixed seat at a time. Combined blocks appear in each analysis track.
      if(focus===null)for(const track of tracks)track.set(pcm,(seq-9)*320)
      else tracks[Number(focus)].set(pcm,(seq-9)*320)
    }
  }
  mixer.stop()
  for(const [i,t] of tracks.entries()){
    assert.ok(t.every(x=>Math.abs(x)<=1))
    writeFileSync(join(root,name+'-'+i+'.pcm'),t)
  }
  writeFileSync(join(root,name+'.flags'),flags)
  times.sort((a,b)=>a-b)
  console.log(name,times[Math.ceil(times.length*.95)-1])
}
