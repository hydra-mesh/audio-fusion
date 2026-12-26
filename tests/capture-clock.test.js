import {test} from 'node:test'
import assert from 'node:assert/strict'
import {capture} from '../dist/index.js'

test('queued worklet audio keeps its capture time across a blocked UI and a suspended clock',async t=>{
  let node,now=0,clock=0,closed=0
  const frames=[],errors=[]
  const track=Object.assign(new EventTarget(),{readyState:'live',stop(){closed++}})
  class Context {
    sampleRate=16000
    get currentTime(){if(clock===null)throw Error('clock failed');return clock/1000}
    audioWorklet={addModule:async()=>{}}
    async resume(){}
    async close(){}
    createMediaStreamSource(){return {connect:n=>n}}
  }
  class Node {
    constructor(){node=this}
    port={postMessage(){},close(){}}
    connect(){}
    disconnect(){}
  }
  const mediaDevices={getUserMedia:async()=>({getTracks:()=>[track],getAudioTracks:()=>[track]})}
  for(const [key,value] of Object.entries({AudioContext:Context,AudioWorkletNode:Node,window:globalThis,
    navigator:{mediaDevices},performance:{now:()=>now}})){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])
  }
  const stop=await capture(f=>frames.push(f),undefined,e=>errors.push(e))
  const send=(seq,endFrame=(seq+1)*320)=>node.port.onmessage({data:{seq,endFrame,pcm:new Float32Array(320)}})
  now=clock=20
  send(0)
  // 700 ms of UI starvation. Only eight buffers can have been in flight.
  now=clock=720
  for(let i=1;i<=8;i++)send(i)
  now=clock=740
  send(36)
  assert.deepEqual(frames.map(f=>Math.round(f.time)),[0,20,40,60,80,100,120,140,160,720])
  // The device clock can itself be stale, then render 700 ms within 35 ms.
  for(let i=37;i<72;i++){
    now=1460+(i-37)
    clock=(i+1)*20
    send(i)
    assert.equal(Math.round(frames.at(-1).time),i*20)
  }
  // Persistent suspension shifts the origin after 100 ms of confirmation.
  for(let i=72;i<=77;i++){
    now=700+(i+1)*20
    clock=(i+1)*20
    send(i)
  }
  assert.equal(Math.round(frames.at(-1).time),2240)
  send(77)
  send(76)
  send(78,NaN)
  send(78,1e15)
  now=NaN
  send(78)
  assert.equal(frames.length,51)
  assert.equal(errors.length,5)
  now=2280
  clock=1580
  send(78)
  assert.equal(Math.round(frames.at(-1).time),2260)
  // Mix corrupt metadata, replayed packets, bursty clocks and real time jumps.
  let seed=92
  for(let seq=79;seq<1079;seq++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const invalid=[NaN,Infinity,-1,1n,{},false,'320',Symbol(),1.5,Number.MAX_SAFE_INTEGER]
    clock+=20
    now+=20+(seed%5-2)+(seq%131===0?300:0)
    const count=frames.length
    send(seq,invalid[seed%invalid.length])
    send(seq-1)
    assert.equal(frames.length,count)
    send(seq)
    assert.equal(frames.length,count+1)
    assert.ok(frames.at(-1).time>frames.at(-2).time && frames.at(-1).time<=now)
  }
  assert.equal(errors.length,2005)
  clock=null
  send(1079)
  assert.match(errors.at(-1).message,/clock failed/)
  stop()
  assert.equal(closed,1)
})
