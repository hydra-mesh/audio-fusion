import {loadDataset} from '@hydra-mesh/benchmark-data'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const {cases}=await loadDataset('tabletop-noise',{offline:true})
const clips=new Map(cases.map(({id,tracks:[{pcm,sampleRateHz}]})=>{
  assert.equal(sampleRateHz,16000)
  const rms=Math.sqrt(pcm.reduce((s,v)=>s+v*v,0)/pcm.length)
  assert(rms>0)
  return [id,{pcm,rms}]
}))

// Preserve the two-mic control with a 17-sample circular offset. RMS targets
// apply to each source before microphone gain, summation and API clipping.
function inputs(scene,level){
  const ids=scene.split('+')
  if(ids.length===1){
    const {pcm,rms}=clips.get(scene)
    return [pcm.map(v=>level/rms*v),pcm.map((_,t)=>level/rms*pcm[(t+17)%pcm.length]*.7)]
  }
  // Place the shorter sounds inside the longer bed. Each sound has a
  // different nearest microphone, with propagation delays up to 3 ms.
  const length=Math.max(...ids.map(id=>clips.get(id).pcm.length))
  const tracks=Array.from({length:4},()=>new Float32Array(length))
  for(const [seat,id] of ids.entries()){
    const {pcm,rms}=clips.get(id)
    for(const [mic,track] of tracks.entries()){
      const distance=Math.abs(mic-seat)
      const start=Math.floor((length-pcm.length)/2)+16*distance
      for(let i=0;i<pcm.length && start+i<length;i++)
        track[start+i]+=pcm[i]*(level/rms)/(1+.5*distance)
    }
  }
  return tracks
}

function replay(createSpeechFusion,tracks){
  const engine=createSpeechFusion({output:'separated',separation:'hybrid'})
  const n=Math.ceil(tracks[0].length/320)
  tracks.forEach((_,i)=>engine.addSource(String(i),16000))
  let frames=0,speech=0,overlap=0
  // Pull at playout time. The first result is the analysis pre-roll and
  // one extra pull emits the last input hop.
  for(let seq=0;seq<=n;seq++){
    if(seq<n)tracks.forEach((track,i)=>{
      const pcm=new Float32Array(320)
      pcm.set(track.subarray(seq*320,seq*320+320))
      engine.pushFrame({id:String(i),seq,time:20*seq,pcm})
    })
    const block=engine.pull(seq*20+160)
    assert.equal(block.time,(seq-1)*20)
    if(seq===0)continue
    frames++
    speech+=Number(block.speech)
    overlap+=Number(block.overlap)
  }
  engine.stop()
  assert.equal(frames,n)
  return [frames,speech,overlap]
}

const builds=process.argv.slice(2)
assert(builds.length,'Expected build arguments such as before=../scratch/quality/base after=dist')
console.log('scene\tmethod\tmics\trms\tframes\tspeech\toverlap')
for(const arg of builds){
  const [name,path]=arg.split('=')
  assert(name && path,'Expected name=directory')
  const {createSpeechFusion}=await import(pathToFileURL(resolve(path,'index.js')))
  for(const scene of [...clips.keys(),'fan+dog','fan+dice','dog+dice','fan+dog+dice']){
    for(const level of [.003,.01,.03]){
      const tracks=inputs(scene,level)
      console.log([scene,name+'-hybrid',tracks.length,level,...replay(createSpeechFusion,tracks)].join('\t'))
    }
  }
}
