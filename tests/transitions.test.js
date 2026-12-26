import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSpeechFusion} from '../dist/index.js'

/** One 20 ms packet with an integer number of tone cycles or silence. */
function packet(id,tick,hz,seq=tick){
  const pcm=Float32Array.from({length:320},(_,i)=>.2*Math.sin(2*Math.PI*hz*i/16000))
  return {id,time:tick*20,seq,pcm}
}

/** Measure signal on the channel carrying this seat, including combined output. */
function level(block,id,count=320){
  const channel=block.channels.find(c=>c.focus===id || c.focus===null)
  if(!channel)return 0
  return Math.sqrt(channel.pcm.subarray(0,count).reduce((sum,x)=>sum+x*x,0)/count)
}

test('a solo third seat is audible during the previous pair’s overlap hold',()=>{
  const mixer=createSpeechFusion({output:'separated'})
  for(const id of ['a','b','c'])mixer.addSource(id,16000)
  for(let tick=0;tick<30;tick++){
    mixer.pushFrame(packet('a',tick,tick<8?300:0))
    mixer.pushFrame(packet('b',tick,tick<8?700:0))
    mixer.pushFrame(packet('c',tick,tick>=10?1000:0))
    const block=mixer.pull(160+tick*20)
    if(tick===7)assert.deepEqual(block.channels.map(c=>c.focus),['a','b'])
    // The returned block follows the inputs by one analysis hop.
    if(tick>=11)assert.ok(level(block,'c')>.08,'lost third seat at '+block.time+' ms')
  }
  mixer.stop()
})

for(const change of ['join','replace','reanchor']){
  test('the continuing seat keeps its pending half-window on peer '+change,()=>{
    const mixer=createSpeechFusion({output:'separated',suppression:0})
    mixer.addSource('a',16000)
    mixer.addSource('b',16000)
    for(let tick=0;tick<14;tick++){
      if(tick===8 && change==='replace'){
        mixer.removeSource('b')
        mixer.addSource('b',16000)
      }
      mixer.pushFrame(packet('a',tick,300))
      const seq=tick<8?tick:change==='replace'?tick-8:change==='reanchor'?tick+20:tick
      mixer.pushFrame(packet('b',tick,tick<8 && change==='join'?0:700,seq))
      const block=mixer.pull(160+tick*20)
      assert.equal(block.time,tick*20-20)
      if(tick===7)assert.equal(block.overlap,change!=='join')
      if(tick>=2){
        // A missing synthesis tail silences the start while the end still sounds normal.
        assert.ok(level(block,'a',80)>.1,'first 5 ms attenuated at '+block.time+' ms')
      }
      if(tick===13)assert.deepEqual(block.channels.map(c=>c.focus),['a','b'])
    }
    const b=mixer.getStats().find(s=>s.id==='b')
    assert.equal(b.resets,change==='reanchor'?1:0)
    mixer.stop()
  })
}
