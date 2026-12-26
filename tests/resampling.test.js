import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSpeechFusion} from '../dist/index.js'

// Isolate the input converter from suppression and low-frequency attenuation.
function replay(rate,hz,order=[0,1,2,3,4,5,6,7]){
  const engine=createSpeechFusion({suppression:0,highpassHz:0})
  engine.addSource('m',rate)
  const packet=new Float32Array(rate/50)
  for(const seq of order){
    for(let i=0;i<packet.length;i++)packet[i]=.5*Math.sin(2*Math.PI*hz*(seq/50+i/rate)+.4)
    engine.pushFrame({id:'m',seq,time:20*seq,pcm:packet})
    packet.fill(NaN)
  }
  const output=new Float32Array(8*320)
  for(let i=0;i<=8;i++){
    const block=engine.pull(160+i*20)
    assert.equal(block.time,(i-1)*20)
    if(i)output.set(block.channels[0].pcm,(i-1)*320)
  }
  engine.stop()
  return output
}

test('speech conversion rejects out-of-band interference and keeps speech in phase',()=>{
  for(const rate of [22050,32000,44100,48000,88200,96000]){
    const alias=replay(rate,10000)
    const power=alias.reduce((s,x)=>s+x*x,0)/alias.length
    assert.ok(power<.125*.001,'less than 30 dB rejection at '+rate)
    const tone=replay(rate,3000)
    for(let i=8;i<tone.length-8;i++){
      const expected=.5*Math.sin(2*Math.PI*3000*i/16000+.4)
      assert.ok(Math.abs(tone[i]-expected)<.003,'phase or seam at '+rate+' sample '+i)
    }
  }
})

test('late neighbours repair both packet edges independently of arrival order',()=>{
  for(const rate of [16050,22050,44100,48000,95950,96000]){
    const ordered=replay(rate,3333)
    const reordered=replay(rate,3333,[3,1,6,0,2,7,5,4])
    assert.deepEqual(reordered,ordered)
    const missing=replay(rate,3333,[0,1,2,4,5,6,7])
    assert.ok(missing.subarray(960,1280).every(x=>Math.abs(x)<1e-6))
    assert.deepEqual(missing.subarray(1600),ordered.subarray(1600))
  }
})

test('all supported fractional phase grids return bounded normalized PCM',()=>{
  for(let rate=16050;rate<=96000;rate+=50){
    const engine=createSpeechFusion({suppression:0,highpassHz:0})
    engine.addSource('m',rate)
    const pcm=new Float32Array(rate/50).fill(.25)
    for(const seq of [1,0])engine.pushFrame({id:'m',time:20*seq,seq,pcm})
    engine.pull(160)
    for(const t of [180,200]){
      const channel=engine.pull(t).channels[0]
      assert.ok(channel.pcm.every(x=>Math.abs(x-.25)<1e-6),'rate '+rate)
    }
    engine.stop()
  }
})
