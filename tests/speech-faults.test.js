import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSpeechFusion} from '../dist/index.js'

const packet=(seq,id='stable',rate=16000)=>({id,seq,time:seq*20,
  pcm: Float32Array.from({length:rate/50},(_,i)=>.3*Math.sin(2*Math.PI*500*i/rate))})
const peak=block=>Math.max(...block.channels[0].pcm.map(Math.abs))

for(const output of ['mixed','separated']){
  test(output+' retains the healthy channel when another source leaves',()=>{
    const audio=createSpeechFusion({output})
    audio.addSource('stable',16000)
    audio.addSource('lost',16000)
    for(let i=0;i<30;i++){
      if(i===12)audio.removeSource('lost')
      audio.pushFrame(packet(i))
      const block=audio.pull(160+i*20)
      if(i>1)assert.ok(peak(block)>.15,'lost peer at block '+i)
    }
  })
  test(output+' tolerates irregular caller timers',()=>{
    const audio=createSpeechFusion({output})
    audio.addSource('stable',16000)
    for(let i=0;i<30;i++){
      audio.pushFrame(packet(i))
      const now=160+i*20+[0,.25,4,-3][i%4]
      const block=audio.pull(now)
      assert.equal(block.time,i*20-20)
      assert.throws(()=>audio.pull(now),RangeError)
      if(i>1)assert.ok(peak(block)>.15,'lost audio at block '+i)
    }
  })
}
test('invalid speech settings reject before opening a stream',()=>{
  for(const key of ['suppression','dominance','latencyMs']){
    for(const value of [Infinity,NaN,null,-1,'1',{},3000])
      assert.throws(()=>createSpeechFusion({[key]:value}),RangeError)
  }
  for(const output of ['aligned','stereo',null,[],1])
    assert.throws(()=>createSpeechFusion({output}),RangeError)
})

test('repeated malformed packets and source churn leave both outputs finite',()=>{
  let seed=8129
  const draw=n=>Math.floor(((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32)*n)
  const steps=Number(process.env.SPEECH_STEPS??300)
  assert.ok(Number.isSafeInteger(steps)&&steps>0)
  for(const [output,separation] of [['mixed'],['separated'],['separated','hybrid']]){
    const mixer=createSpeechFusion({output,separation})
    const rates=[16000,44100,48000,88200]
    const first=rates.map(()=>0)
    rates.forEach((rate,i)=>mixer.addSource('source'+i,rate))
    for(let seq=0;seq<steps;seq++){
      for(const [i,rate] of rates.entries()){
        const id='source'+i
        if(!draw(79)){
          mixer.removeSource(id)
          mixer.addSource(id,rate)
          first[i]=seq
        }
        const frame={...packet(seq,id,rate),seq:seq-first[i]}
        switch(draw(12)){
          case 0:continue
          case 1:frame.pcm[draw(frame.pcm.length)]=NaN;break
          case 2:frame.pcm.fill(3.4028234663852886e38);break
          case 3:frame.time+=2000;break
          case 4:frame.pcm.fill(0);break
          case 5:assert.throws(()=>mixer.pushFrame({...frame,seq:null}),RangeError);break
          case 6:mixer.pushFrame(frame);break
          case 7:frame.pcm=frame.pcm.map(()=>draw(2)*2-1);break
          case 8:assert.throws(()=>mixer.pushFrame({...frame,pcm:new Float32Array()}),RangeError);break
        }
        mixer.pushFrame(frame)
      }
      const block=mixer.pull(160+seq*20)
      assert.equal(block.time,seq*20-20)
      assert.equal(block.channels.length,output==='separated' && block.overlap?2:1)
      for(const channel of block.channels){
        assert.equal(channel.pcm.length,320)
        assert.ok(channel.pcm.every(x=>Math.abs(x)<=1))
        channel.pcm.fill(NaN)
      }
      assert.ok(mixer.getStats().every(s=>s.buffered<=128 && Number.isFinite(s.rms)))
    }
    mixer.stop()
    assert.deepEqual(mixer.getStats(),[])
    assert.throws(()=>mixer.pull(1e6),/Stopped/)
  }
})
