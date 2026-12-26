import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSpeechFusion} from '../dist/index.js'

test('hybrid confirms a correlated pair before applying the full hold',()=>{
  function count(pulses,overlapHoldMs=340){
    const engine=createSpeechFusion({output:'separated',separation:'hybrid',overlapHoldMs})
    for(const id of ['a','b'])engine.addSource(id,16000)
    let splits=0
    for(let seq=0;seq<32;seq++){
      const x=new Float32Array(320).map((_,i)=>.6*Math.sin(2*Math.PI*300*i/16000))
      const y=x.map((v,i)=>.45*v+(seq>=2 && seq<2+pulses ? .28*Math.sin(2*Math.PI*700*i/16000) : 0))
      for(const [id,pcm] of [['a',x],['b',y]])engine.pushFrame({id,time:20*seq,seq,pcm})
      splits+=Number(engine.pull(seq*20+160).overlap)
    }
    engine.stop()
    return splits
  }
  assert.equal(count(2,0),1)
  assert.equal(count(2,60),4)
  assert.equal(count(2),6)
  assert.equal(count(3,0),2)
  assert.equal(count(3),19)
})
