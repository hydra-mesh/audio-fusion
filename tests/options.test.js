import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSpeechFusion,resolveSpeechOptions} from '../dist/index.js'

const hybrid={output:'separated',separation:'hybrid'}
const defaults={
  output:'mixed',separation:'mask',latencyMs:160,suppression:.8,dominance:3,inputGainDb:{},
  highpassHz:93.75,overlapHoldMs:340,hybridMaxGain:4,hybridPowerLimit:2
}

function render(options,signal,ticks=16){
  const mixer=createSpeechFusion(options)
  const ids=['a','b']
  for(const id of ids)mixer.addSource(id,16000)
  const blocks=[]
  for(let seq=0;seq<ticks;seq++){
    const time=20*seq
    for(const id of ids){
      const pcm=Float32Array.from({length:320},(_,i)=>signal(id,seq,2*Math.PI*i/16000))
      mixer.pushFrame({id,time,seq,pcm})
    }
    blocks.push(mixer.pull(time+160))
  }
  mixer.stop()
  return blocks
}

function pair(id,seq,t){
  const a=.2*Math.sin(300*t),b=.15*Math.cos(700*t)
  return id==='a'?a+.2*b:b+.2*a
}

function energy(blocks){
  let sum=0
  for(const {channels} of blocks)for(const {pcm} of channels)for(const x of pcm)sum+=x*x
  return sum
}

test('resolved defaults round-trip through the public speech mixer',()=>{
  assert.deepEqual(resolveSpeechOptions(),defaults)
  for(const options of [{},hybrid]){
    const resolved=resolveSpeechOptions(Object.freeze({...options}))
    assert.deepEqual(resolved,{...defaults,...options})
    assert.deepEqual(resolveSpeechOptions(resolved),resolved)
    assert.deepEqual(render(resolved,pair),render(options,pair))
  }
})

test('the standalone resolver rejects misspelled and inherited object key names',()=>{
  for(const key of ['highPassHz','overlapHold','constructor','__proto__']){
    assert.throws(()=>resolveSpeechOptions({...hybrid,[key]:1}),TypeError)
  }
  const options={...hybrid,highpassHz:125.5,hybridMaxGain:1.75,hybridPowerLimit:2.5,overlapHoldMs:60}
  assert.deepEqual(resolveSpeechOptions(options),{...defaults,...options})
})

test('resolver and mixer enforce numeric bounds and hybrid-only settings',()=>{
  const limits={
    highpassHz:[0,300],overlapHoldMs:[0,1000],hybridMaxGain:[1,4],hybridPowerLimit:[1,4]
  }
  for(const [key,[min,max]] of Object.entries(limits)){
    for(const value of [min,max]){
      const options={...hybrid,[key]:value}
      assert.equal(resolveSpeechOptions(options)[key],value)
      createSpeechFusion(options).stop()
    }
    for(const value of [min-1,max+1,NaN,Infinity,'1',null]){
      for(const open of [resolveSpeechOptions,createSpeechFusion])
        assert.throws(()=>open({...hybrid,[key]:value}),RangeError)
    }
  }
  for(const open of [resolveSpeechOptions,createSpeechFusion]){
    for(const overlapHoldMs of [1,19.5,21,999])assert.throws(()=>open({overlapHoldMs}),RangeError)
    for(const output of ['mixed','separated']){
      assert.throws(()=>open({output,hybridMaxGain:2}),RangeError)
      assert.throws(()=>open({output,hybridPowerLimit:1}),RangeError)
    }
  }
})

test('raising the high-pass frequency attenuates a 50 Hz hum',()=>{
  const hum=(id,seq,t)=>.1*Math.sin(50*t)
  const power=highpassHz=>energy(render({highpassHz,suppression:0},hum))
  assert.ok(power(0)>10*power(300))
})

test('overlap hold extends the same split by exactly the requested number of hops',()=>{
  const signal=(id,seq,t)=>seq<8?pair(id,seq,t):0
  const splits=overlapHoldMs=>render({output:'separated',overlapHoldMs},signal,64)
    .filter(block=>block.overlap).length
  const first=splits(0)
  assert.ok(first>0)
  for(const hold of [20,340,1000])assert.equal(splits(hold),first+hold/20)
})

test('hybrid gain raises quiet input and the power limit changes separated output',()=>{
  const quiet=(id,seq,t)=>id==='a' ? .01*Math.sin(300*t):0
  const gain=hybridMaxGain=>energy(render({...hybrid,hybridMaxGain,suppression:0},quiet))
  assert.ok(gain(4)>10*gain(1))
  const split=hybridPowerLimit=>render({...hybrid,hybridPowerLimit,suppression:0},pair)
  const low=split(1),high=split(4)
  assert.ok(low.some(block=>block.overlap))
  assert.deepEqual(low.map(b=>b.overlap),high.map(b=>b.overlap))
  assert.ok(energy(high)>energy(low))
})
