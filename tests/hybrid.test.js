import {test} from 'node:test'
import assert from 'node:assert/strict'
import {loadDataset} from '@hydra-mesh/benchmark-data'
import {createSpeechFusion} from '../dist/index.js'

test('hybrid is opt-in and requires separated output',()=>{
  assert.throws(()=>createSpeechFusion({separation:'hybrid'}),RangeError)
  for(const separation of [NaN,1,{},null,'aligned',''])
    assert.throws(()=>createSpeechFusion({output:'separated',separation}),RangeError)
})

test('central room pair keeps two finite, distinct streams on the original timeline',async()=>{
  const {cases:[{tracks}]}=await loadDataset('room-pair',{offline:true,version:'1.0.0'})
  const ids=['a','b']
  const mixer=createSpeechFusion({output:'separated',separation:'hybrid'})
  tracks.forEach(({sampleRateHz},i)=>mixer.addSource(ids[i],sampleRateHz))
  const length=Math.floor(tracks[0].pcm.length/320)
  let split=0
  for(let seq=0;seq<length+32;seq++){
    if(seq<length)tracks.forEach(({pcm},i)=>mixer.pushFrame({seq,time:20*seq,id:ids[i],
      pcm:pcm.subarray(seq*320,seq*320+320)}))
    const block=mixer.pull(160+seq*20)
    assert.equal(block.time,seq*20-20)
    for(const {pcm} of block.channels){
      assert.equal(pcm.length,320)
      assert.ok(pcm.every(x=>Math.abs(x)<=1))
    }
    if(block.overlap){
      assert.deepEqual(block.channels.map(x=>x.focus),ids)
      const [a,b]=block.channels
      if(a.pcm.some((x,i)=>Math.abs(x-b.pcm[i])>.01))split++
    }
    if(seq===length+31){
      assert.equal(block.overlap,false)
      assert.ok(block.channels[0].pcm.every(x=>x===0))
    }
  }
  mixer.stop()
  assert.ok(split>10,'distinct overlap blocks '+split)
})

test('swapping microphone labels preserves the physical direction through a pair change',()=>{
  function run(ids){
    const engine=createSpeechFusion({output:'separated',separation:'hybrid',suppression:0})
    for(const id of ids)engine.addSource(id,16000)
    const result=[]
    for(let seq=0;seq<24;seq++){
      const partner=seq<12?1:2
      if(seq===12)engine.removeSource(ids[1])
      for(const i of [0,partner]){
        const pcm=Float32Array.from({length:320},(_,j)=>{
          const phase=Math.PI*j/8000
          return (i===0?.24:.042)*Math.sin(300*phase)+(i===0?.035:.22)*Math.cos(phase*(partner===1?700:900))
        })
        engine.pushFrame({id:ids[i],seq,time:20*seq,pcm})
      }
      const block=engine.pull(seq*20+160)
      if(seq%12<2)continue
      assert.equal(block.channels.length,2)
      for(const i of [0,partner]){
        const {pcm}=block.channels.find(c=>c.focus===ids[i])
        const level=hz=>Math.hypot(...[Math.cos,Math.sin].map(fn=>
          pcm.reduce((s,v,j)=>s+v*fn(hz*Math.PI*j/8000),0)/160))
        const self=level(i?partner===1?700:900:300)
        const spill=level(i?300:partner===1?700:900)
        assert.ok(self>.07 && spill<.02,JSON.stringify({seq,i,self,spill}))
        result.push(pcm)
      }
    }
    engine.stop()
    return result
  }
  assert.deepEqual(run(['a','b','c']),run(['z','y','x']))
})
