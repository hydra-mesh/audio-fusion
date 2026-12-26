import {test} from 'node:test'
import assert from 'node:assert/strict'
import {loadDataset,loadSpeech} from '@hydra-mesh/benchmark-data'
import {createSpeechFusion} from '../dist/index.js'

const fixture={version:'1.0.0',offline:true}
const rms=x=>Math.sqrt(x.reduce((sum,v)=>sum+v*v,0)/x.length)
const scale=(x,level)=>{
  const gain=level/rms(x)
  return x.map(v=>gain*v)
}

function openPair(){
  const mixer=createSpeechFusion({output:'separated',separation:'hybrid'})
  for(const id of ['near','far'])mixer.addSource(id,16000)
  return mixer
}

function play(mixer,seq,near,far){
  const time=20*seq
  mixer.pushFrame({id:'near',seq,time,pcm:near})
  mixer.pushFrame({id:'far',seq,time,pcm:far})
  const block=mixer.pull(time+160)
  assert.equal(block.time,time-20)
  assert.equal(block.overlap,false)
  assert.equal(block.channels.length,1)
  return block
}

test('hybrid detects a quiet Dutch reader on the emitted hop',async()=>{
  const [clip]=await loadSpeech('fleurs-smoke',{...fixture,caseId:'nl-10042455874761876908'})
  const level=.0005
  const signal=scale(clip.pcm,level)
  const mixer=openPair()
  const silence=new Float32Array(320)
  let active=0,hits=0
  for(let i=0;i<signal.length;i+=320){
    const block=play(mixer,i/320,signal.subarray(i,i+320),silence)
    // Only score high-energy hops in the clean reference. The detector
    // returns the previous hop, including when a syllable begins or ends.
    if(i>0 && rms(signal.subarray(i-320,i))>level){
      active++
      if(block.speech)hits++
    }
  }
  mixer.stop()
  assert.ok(active>100 && hits>=.98*active,`quiet reader: ${hits}/${active}`)
})

test('replacing a quiet microphone clears its pitch hold while the peer stays',()=>{
  const mixer=openPair()
  const vowel=Float32Array.from({length:320},(_,i)=>.001*Math.sin(2*Math.PI*200*i/16000))
  const silence=new Float32Array(320)
  let block
  for(let seq=0;seq<5;seq++)block=play(mixer,seq,vowel,silence)
  assert.equal(block.speech,true)
  mixer.removeSource('near')
  mixer.addSource('near',16000)
  for(let seq=5;seq<15;seq++){
    const next=play(mixer,seq,silence,silence)
    assert.equal(next.speech,false)
    assert.ok(next.channels[0].pcm.every(x=>x===0))
  }
  mixer.stop()
})

test('two delayed copies of a table fan trigger neither speech nor a split',async()=>{
  const {cases:[fan]}=await loadDataset('tabletop-noise',{...fixture,caseId:'fan'})
  const signal=scale(fan.tracks[0].pcm,.03)
  const mixer=openPair()
  const offset=17
  for(let i=0;i+320+offset<=signal.length;i+=320){
    const near=signal.subarray(i,i+320)
    const far=signal.subarray(i+offset,i+offset+320).map(x=>.7*x)
    assert.equal(play(mixer,i/320,near,far).speech,false)
  }
  mixer.stop()
})
