import {test} from 'node:test'
import assert from 'node:assert/strict'

/** Load the distributed processor with a deterministic render clock and port. */
test('a missing channel preserves time and buffer exhaustion skips whole packets',async t=>{
  const sent=[]
  let Processor
  globalThis.sampleRate=16000
  globalThis.currentFrame=0
  globalThis.AudioWorkletProcessor=class {
    port={postMessage:frame=>sent.push(frame)}
  }
  globalThis.registerProcessor=(_,type)=>{Processor=type}
  t.after(()=>{
    delete globalThis.sampleRate
    delete globalThis.currentFrame
    delete globalThis.AudioWorkletProcessor
    delete globalThis.registerProcessor
  })
  await import('../dist/meter.js')
  const worklet=new Processor()
  const render=(length,value)=>{
    const input=value===undefined?[]:[new Float32Array(length).fill(value)]
    assert.equal(worklet.process([input],[[new Float32Array(length)]]),true)
    globalThis.currentFrame+=length
  }
  render(128,.25)
  render(128)
  render(64,-.25)
  assert.equal(sent.length,1)
  assert.deepEqual(sent[0].pcm,new Float32Array(320).fill(.25,0,128).fill(-.25,256))
  for(let i=0;i<10;i++)render(320,.5)
  assert.equal(sent.length,8)
  worklet.port.onmessage({data:sent[0].pcm})
  render(320,.75)
  assert.equal(sent.at(-1).seq,11)
  assert.equal(sent.at(-1).endFrame,3840)
  assert.ok(sent.at(-1).pcm.every(x=>x===.75))
})
