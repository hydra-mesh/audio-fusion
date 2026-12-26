import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createAudioFusion} from '../dist/index.js'
const frame=(seq,id='a',value=.25,rate=16000)=>({id,seq,time:20*seq,pcm:new Float32Array(rate/50).fill(value)})
test('reorder, offset, duplicates, gaps, restart and cleanup',()=>{
 const e=createAudioFusion()
 e.addSource('a',16000)
 for(const i of [1,0,1,3]) e.pushFrame(frame(i))
 assert.equal(e.pull(140)[0],0)
 assert.equal(e.pull(160)[0],.25)
 assert.equal(e.pull(180)[0],.25)
 assert.equal(e.pull(200)[0],0)
 e.pushFrame(frame(0))
 assert.equal(e.getStats()[0].dropped,2)
 e.removeSource('a')
 e.addSource('a',48000)
 e.pushFrame({...frame(0,'a',-3,48000),time:60})
 assert.equal(e.pull(220)[319],-1)
 e.stop()
 assert.deepEqual(e.getStats(),[])
 assert.throws(()=>e.pushFrame(frame(1)))
})
test('two tones survive simultaneous capture at independent rates',()=>{
 const e=createAudioFusion()
 for(const [id,rate,hz,level] of [['a',44100,300,.5],['b',48000,700,.1]]){
  e.addSource(id,rate)
  for(let i=0;i<60;i++){
   const f=frame(i,id,0,rate)
   f.pcm=f.pcm.map((_,j)=>level*Math.sin(2*Math.PI*hz*j/rate))
   e.pushFrame(f)
  }
 }
 let out
 for(let i=0;i<60;i++)out=e.pull(i*20+160)
 for(const hz of [300,700])assert.ok(out.reduce((s,x,i)=>s+x*Math.sin(2*Math.PI*hz*i/16000),0)/160>.035)
 assert.ok(Math.abs(e.getStats().reduce((s,x)=>s+x.gain,0)-1)<1e-6)
})
test('overflow, invalid frames, silence and fallback',()=>{
 const e=createAudioFusion()
 e.addSource('a',16000)
 e.addSource('b',16000)
 assert.throws(()=>e.pushFrame(frame(-1)))
 for(let i=0;i<200;i++)e.pushFrame(frame(i))
 assert.equal(e.getStats()[0].buffered,128)
 assert.equal(e.pull(160+199*20)[0],.25)
 assert.ok(e.pull(4160).every(x=>x===0))
})
test('a producer resuming after suspension does not stay behind forever',()=>{
 const e=createAudioFusion()
 e.addSource('a',16000)
 e.pushFrame(frame(0))
 e.pull(160)
 e.pull(6000)
 e.pushFrame({...frame(1),time:6000})
 assert.equal(e.pull(6160)[0],.25)
 assert.equal(e.getStats()[0].resets,1)
})
test('default gives quiet and loud microphones equal shares',()=>{
 const e=createAudioFusion()
 for(const id of ['a','b'])e.addSource(id,16000)
 for(let seq=0;seq<100;seq++){
  e.pushFrame(frame(seq,'a',.4))
  e.pushFrame(frame(seq,'b',.04))
  e.pull(seq*20+160)
 }
 assert.deepEqual(e.getStats().map(s=>s.gain),[.5,.5])
})
test('invalid JavaScript options and identifiers fail before allocating a source',()=>{
  assert.throws(()=>createAudioFusion({mode:'automatic'}),RangeError)
  for(const latencyMs of [-1,2001,NaN])assert.throws(()=>createAudioFusion({latencyMs}),RangeError)
  const mixer=createAudioFusion({latencyMs:2000})
  for(const id of [1,{},''])assert.throws(()=>mixer.addSource(id,16000),RangeError)
  assert.deepEqual(mixer.getStats(),[])
  mixer.addSource('a',96000)
  mixer.pushFrame(frame(0,'a',.25,96000))
  assert.equal(mixer.pull(2000)[319],.25)
  assert.throws(()=>mixer.pull(2000),RangeError)
  assert.ok(mixer.pull(2020).every(x=>x===0))
  mixer.stop()
})
test('private packet reuse never aliases a returned block or a pending neighbour',()=>{
  for(const mode of ['equal','naive'])for(const rate of [16000,44100,48000,96000]){
    const mixer=createAudioFusion({mode})
    mixer.addSource('a',rate)
    const input=new Float32Array(rate/50)
    const blocks=[]
    for(let seq=0;seq<24;seq++){
      const packet={id:'a',seq,time:20*seq,pcm:input}
      if(seq%3===2){
        input.fill(.9)
        input[input.length-1]=NaN
        mixer.pushFrame(packet)
      }
      input.fill(seq/32)
      mixer.pushFrame(packet)
      input.fill(-1)
      if(seq>=3)blocks.push(mixer.pull(160+20*(seq-3)))
    }
    assert.equal(mixer.getStats()[0].dropped,8)
    for(const [seq,block] of blocks.entries()){
      assert.ok(block.every(x=>Math.abs(x-seq/32)<1e-6))
    }
    mixer.stop()
  }
})
test('a proxy cannot inject a frame while a private packet is being filled',()=>{
  const mixer=createAudioFusion()
  mixer.addSource('a',16000)
  const pcm=new Proxy(frame(0).pcm,{
    get(target,key){
      if(key==='0')mixer.pushFrame(frame(1))
      return target[key]
    }
  })
  assert.throws(()=>mixer.pushFrame({...frame(0),pcm}),RangeError)
  assert.equal(mixer.getStats()[0].buffered,0)
  mixer.pushFrame(frame(0))
  assert.equal(mixer.pull(160)[0],.25)
  mixer.stop()
})
