import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createLiveSpeechFusion,createSpeechFusion,resolveSpeechOptions} from '../dist/index.js'

test('worker recovery replays private packets once and forgets a removed microphone',async t=>{
  let worker,options,clock=1000
  t.mock.method(performance,'now',()=>clock)
  t.mock.timers.enable({apis:['setInterval']})
  const original=globalThis.Worker
  globalThis.Worker=class {
    constructor(){worker=this}
    postMessage(message){if(message.options)options=structuredClone(message.options)}
    terminate(){}
  }
  t.after(()=>{globalThis.Worker=original})
  const blocks=[],errors=[]
  const overrides={latencyMs:80,output:'separated',separation:'hybrid',
    inputGainDb:{keep:3,drop:-3},highpassHz:275,overlapHoldMs:60,hybridMaxGain:1.5,hybridPowerLimit:1}
  const engine=createLiveSpeechFusion({...overrides,
    onBlock:b=>blocks.push(b),onError:e=>errors.push(e)})
  assert.deepEqual(options,resolveSpeechOptions(overrides))
  const reference=createSpeechFusion(overrides)
  for(const id of ['keep','drop']){
    engine.addSource(id,16000)
    reference.addSource(id,16000)
  }
  worker.onmessage({data:{block:{time:900,speech:false,overlap:false,
    channels:[{focus:null,pcm:new Float32Array(320)}]}}})
  for(let seq=0;seq<16;seq++){
    for(const [id,hz] of [['keep',200],['drop',700]]){
      const pcm=Float32Array.from({length:320},(_,i)=>.25*Math.sin(2*Math.PI*hz*i/16000))
      assert.ok(engine.pushFrame({id,time:920+20*seq,seq,pcm}))
      if(id==='keep')reference.pushFrame({id,time:920+20*seq,seq,pcm:pcm.slice()})
      pcm.fill(0)
    }
  }
  engine.removeSource('drop')
  engine.addSource('drop',16000)
  clock+=240
  worker.onerror({preventDefault(){},message:'worker failed'})
  await Promise.resolve()
  t.mock.timers.tick(10)
  assert.equal(errors.length,1)
  assert.equal(blocks.length,13)
  for(const [i,block] of blocks.entries()){
    assert.equal(block.time,900+20*i)
    assert.equal(block.channels.length,1)
    const expected=reference.pull(1000+i*20)
    if(i){
      assert.deepEqual(block,expected)
      assert.ok(block.channels[0].pcm.some(x=>x>.1))
    }
  }
  reference.stop()
  engine.stop()
})
