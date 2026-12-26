import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSpeechFusion} from '../dist/index.js'

const tone=(hz,i)=>Math.sin(2*Math.PI*hz*i/16000)
const frame=(seq,id,fn)=>({seq,id,time:seq*20,pcm:Float32Array.from({length:320},(_,i)=>fn(i+seq*320))})
const amplitude=(pcm,hz)=>Math.abs(pcm.reduce((s,x,i)=>s+x*tone(hz,i),0)/160)

test('two directions produce independent masked signals with a shared timestamp',()=>{
  for(const output of ['mixed','separated']){
    const mixer=createSpeechFusion({output})
    for(const id of ['left','right'])mixer.addSource(id,16000)
    let result
    for(let seq=0;seq<8;seq++){
      mixer.pushFrame(frame(seq,'left',i=>.3*tone(300,i)+.06*tone(700,i)))
      mixer.pushFrame(frame(seq,'right',i=>.05*tone(300,i)+.2*tone(700,i)))
      result=mixer.pull(160+seq*20)
      assert.equal(result.time,seq*20-20)
      for(const {pcm} of result.channels)assert.equal(pcm.length,320)
    }
    assert.ok(result.speech && result.overlap)
    if(output==='mixed'){
      assert.equal(result.channels.length,1)
      for(const hz of [300,700])assert.ok(amplitude(result.channels[0].pcm,hz)>.1)
    }else{
      assert.deepEqual(result.channels.map(c=>c.focus),['left','right'])
      for(const [index,hz,other] of [[0,300,700],[1,700,300]]){
        const {pcm}=result.channels[index]
        assert.ok(amplitude(pcm,hz)>.1)
        assert.ok(amplitude(pcm,other)<.012)
      }
    }
    for(let seq=8;seq<30;seq++)result=mixer.pull(seq*20+160)
    assert.equal(result.channels.length,1)
    assert.ok(!result.speech && !result.overlap)
    assert.ok(result.channels[0].pcm.every(x=>x===0))
    mixer.stop()
  }
})

test('coherent delayed copies reinforce instead of cancelling or triggering overlap',()=>{
  const mixer=createSpeechFusion({output:'separated',suppression:0})
  const signal=i=>.25*tone(500,i)+.1*tone(750,i)+.05*tone(1150,i)
  for(const id of ['a','b'])mixer.addSource(id,16000)
  for(let seq=0;seq<12;seq++){
    mixer.pushFrame(frame(seq,'a',signal))
    mixer.pushFrame(frame(seq,'b',i=>signal(i-16)))
    const block=mixer.pull(160+seq*20)
    assert.equal(block.channels.length,1)
    assert.equal(block.overlap,false)
    if(seq>1)assert.ok(amplitude(block.channels[0].pcm,500)>.2)
  }
})

test('separation cancels phase-shifted bleed while preserving the near tone',()=>{
  for(const phase of [.2,1.3,-1.7]){
    const mixer=createSpeechFusion({output:'separated',suppression:0})
    for(const id of ['a','b'])mixer.addSource(id,16000)
    let block
    for(let seq=0;seq<16;seq++){
      mixer.pushFrame(frame(seq,'a',i=>.25*tone(300,i)+.09*Math.sin(2*Math.PI*700*i/16000+phase)))
      mixer.pushFrame(frame(seq,'b',i=>.21*tone(700,i)+.05*Math.cos(2*Math.PI*300*i/16000)))
      block=mixer.pull(160+seq*20)
    }
    assert.ok(block.overlap)
    const {pcm,focus}=block.channels[0]
    assert.equal(focus,'a')
    // Measure both quadratures so a phase shift alone cannot pass.
    const level=hz=>Math.hypot(amplitude(pcm,hz),
      pcm.reduce((sum,v,i)=>sum+v*Math.cos(2*Math.PI*hz*i/16000),0)/160)
    assert.ok(level(300)>.23)
    assert.ok(level(700)<.001)
    mixer.stop()
  }
})
