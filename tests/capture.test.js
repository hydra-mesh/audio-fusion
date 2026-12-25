import {test} from 'node:test'
import assert from 'node:assert/strict'
import {capture} from '../dist/index.js'

test('cancel pending permission, release late track and allow retry', async t=>{
  let contexts=0, tracks=0, requests=0
  const permission=Promise.withResolvers()
  const requested=Promise.withResolvers()
  const track=Object.assign(new EventTarget(),{readyState:'live',stop(){tracks++}})
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]}
  class Context {
    sampleRate=48000
    audioWorklet={addModule:async()=>{}}
    resume(){return Promise.resolve()}
    async close(){contexts++;this.state='closed'}
    createMediaStreamSource(){return {connect:node=>node}}
  }
  class Node {
    port={close(){}}
    disconnect(){}
    connect(){}
  }
  const mediaDevices={getUserMedia(){
    requests++
    requested.resolve()
    return requests===1?permission.promise:Promise.resolve(stream)
  }}
  for(const [key,value] of Object.entries({AudioContext:Context,AudioWorkletNode:Node,window:globalThis,navigator:{mediaDevices}})){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])
  }
  const controller=new AbortController()
  const pending=capture(assert.fail,controller.signal)
  await requested.promise
  controller.abort()
  const outcome=await Promise.race([pending.catch(e=>e.name),new Promise(resolve=>setImmediate(resolve))])
  assert.equal(outcome,'AbortError')
  assert.equal(contexts,1)
  permission.resolve(stream)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(tracks,1)
  const release=await capture(assert.fail)
  release()
  release()
  assert.equal(contexts,2)
  assert.equal(tracks,2)
})
