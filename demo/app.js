import {capture,createLiveFusion} from './dist/index.js'

const $ = id => document.getElementById(id)
const status = text => $('status').textContent = text
const flags = {
  secure: isSecureContext, audio: !!window.AudioContext, worklet: !!window.AudioWorkletNode,
  mic: !!navigator.mediaDevices?.getUserMedia, rtc: !!window.RTCPeerConnection,
  isolated: !!window.crossOriginIsolated, sharedBuffer: !!window.SharedArrayBuffer,
  webGPU: !!navigator.gpu
}
$('caps').textContent = Object.entries(flags).map(([k,v])=>k+' '+(v?'✓':'×')).join('  ·  ')
let bench, session, preview
const row = cells => {
  const tr = document.createElement('tr')
  for (const cell of cells) tr.insertCell().textContent = cell
  return tr
}

function plot(a,b) {
  const ctx = $('scope').getContext('2d')
  ctx.clearRect(0,0,1600,210)
  for(const [index, signal] of [a,b].entries()) {
    ctx.fillStyle = index ? '#70efce' : '#9eb6ff'
    for (let i=0;i<320;i++) {
      const height = Math.max(1,100*Math.max(...signal.subarray(i*400,i*400+400).map(Math.abs)))
      ctx.fillRect(i*5,52+105*index-height,3,height*2)
    }
  }
}

plot(Float32Array.from({length:128000},(_,i)=>i<96000?.42*(.6+.4*Math.sin(i*Math.PI*6/16000)):0),
     Float32Array.from({length:128000},(_,i)=>i>32000?.14*(.6+.4*Math.sin(i*Math.PI*8/16000)):0))
$('plot').textContent='Clean envelopes · loud / quiet'

$('run').onclick = () => {
  $('progress').textContent='Processing 400 frames per microphone…'
  $('run').disabled=true
  const worker = new Worker('./benchmark.js',{type:'module'})
  const done = message => {
    worker.terminate()
    $('run').disabled=false
    $('progress').textContent=message
  }
  worker.onerror = () => done('Benchmark failed. Check module worker support and reload.')
  worker.onmessage = ({data}) => {
    bench=data
    plot(data.a,data.b)
    $('plot').textContent='Output · naive / equal'
    $('metrics').replaceChildren(...data.metrics.map(m=>row([
      m.mode,m.quietDb.toFixed(2)+' dB',m.peak.toFixed(3),
      m.p95ms?m.p95ms.toFixed(2)+' ms':'timer floor',m.rtf.toFixed(4)
    ])))
    $('results').hidden=false
    done('Complete · A uses arrival order, equal and adaptive use capture time.')
  }
  worker.postMessage(null)
}

function schedule(ctx,pcm,when) {
  const source = ctx.createBufferSource()
  source.buffer=ctx.createBuffer(1,pcm.length,16000)
  source.buffer.copyToChannel(pcm,0)
  source.connect(ctx.destination)
  source.start(when)
  return source
}
function stopPreview() {
  preview?.close()
  preview=undefined
}
$('stop').onclick = stopPreview
for(const key of ['a','b']) $('play'+key.toUpperCase()).onclick = () => {
  stopPreview()
  const ctx = preview = new AudioContext()
  ctx.resume().catch(()=>{$('progress').textContent='Audio output unavailable.'})
  schedule(ctx,bench[key],0).onended=()=>{if(preview===ctx)stopPreview()}
}

// 20 ms of PCM16 LE with source epoch, sequence and sender's monotonic clock.
function encode({pcm,seq,time,sampleRate},epoch) {
  const d=new DataView(new ArrayBuffer(20+pcm.length*2))
  d.setUint32(0,epoch)
  d.setUint32(4,seq)
  d.setFloat64(8,time)
  d.setUint32(16,sampleRate)
  pcm.forEach((v,i)=>d.setInt16(20+i*2,Math.max(-1,Math.min(1,v))*32767,true))
  return new Uint8Array(d.buffer)
}
function receive(s,{data,peerId,topic}) {
  if(s!==session || topic!=='fusion-v1' || !(data instanceof Uint8Array) || data.length<20)return
  const d=new DataView(data.buffer,data.byteOffset,data.length)
  const epoch=d.getUint32(0), seq=d.getUint32(4), time=d.getFloat64(8), rate=d.getUint32(16)
  if(rate<16000||rate>96000||rate%50||data.length!==20+rate/25||!Number.isFinite(time))return
  const now=performance.now()
  const id='remote-'+peerId
  let src=s.inputs.get(id)
  if(!src || src.epoch!==epoch || src.rate!==rate) {
    if(src)s.engine.removeSource(id)
    s.engine.addSource(id,rate)
    src={epoch,rate,offset:s.clocks.get(peerId)?.offset ?? now-time-20}
    s.inputs.set(id,src)
  }
  src.last=now
  s.received++
  const pcm=Float32Array.from({length:rate/50},(_,i)=>d.getInt16(20+i*2,true)/32768)
  s.engine.pushFrame({id,seq,time:time+src.offset,pcm})
}
async function measure(s,id) {
  try {
    const start=performance.now()
    const time=await s.room.request('clock',null,{target:id,timeoutMs:1500})
    const end=performance.now(), rtt=end-start
    if(Number.isFinite(time) && rtt<(s.clocks.get(id)?.rtt ?? Infinity)) {
      s.clocks.set(id,{rtt,offset:(start+end)/2-time})
    }
  } catch { /* First arrival provides a fallback. */ }
}

function update(s) {
  const peers=s.room.peers.filter(p=>p.state==='connected')
  $('state').textContent=peers.length+' connected peers'
  const rtt=peers.map(p=>s.clocks.get(p.peerId)?.rtt).filter(Number.isFinite)
  $('health').textContent=s.received+' received · '+s.failed+' send drops · '+(rtt.length?'best RTT '+Math.round(Math.min(...rtt))+' ms':'awaiting clock probe')
  for(const [id,src] of s.inputs) if(performance.now()-src.last>1600) {
    s.engine.removeSource(id)
    s.inputs.delete(id)
  }
  $('sources').replaceChildren(...s.stats.map((v,i)=>row([
    v.id==='local'?'This mic':'Peer '+(i+1),v.rms.toFixed(3),v.gain.toFixed(2),v.buffered,Math.round(v.driftPpm),v.missing
  ])))
}

function stopMic(s) {
  s.ticket?.abort()
  s.ticket=null
  s.stop?.()
  s.stop=null
  s.engine?.removeSource('local')
  $('mic').textContent='Enable microphone'
  status('Microphone off.')
}
$('mic').onclick=async () => {
  const s=session
  if(s.ticket)return stopMic(s)
  const ticket=s.ticket=new AbortController()
  const epoch=crypto.getRandomValues(new Uint32Array(1))[0]
  status('Waiting for microphone permission and audio device…')
  $('mic').textContent='Cancel microphone'
  let added=false
  try {
    const stop=await capture(frame=>{
      if(session!==s || ticket!==s.ticket)return
      if(!added){s.engine.addSource('local',frame.sampleRate);added=true}
      if(s.room.peers.some(p=>p.state==='connected')) {
        if(s.pending>=5)s.failed++
        else {
          s.pending++
          s.room.send('fusion-v1',encode(frame,epoch)).catch(()=>s.failed++).finally(()=>s.pending--)
        }
      }
      s.engine.pushFrame({...frame,id:'local'})
    },ticket.signal,error=>{
      if(session!==s || ticket!==s.ticket)return
      if(error instanceof RangeError)return status('Skipped invalid microphone block.')
      stopMic(s)
      status('Capture stopped. Check the device and enable the microphone again.')
    })
    if(session!==s || ticket!==s.ticket)return stop()
    s.stop=stop
    $('mic').textContent='Stop microphone'
    status('Live microphone · sharing with all connected room peers.')
  } catch(e) {
    if(session===s && ticket===s.ticket) {
      stopMic(s)
      status('Capture failed. Check permission and audio device. '+e.name)
    }
  }
}
$('listen').onclick=()=>{
  const s=session
  if(s.ctx) {
    s.ctx.close()
    s.ctx=null
    $('listen').textContent='Listen on headphones'
  } else {
    stopPreview()
    s.ctx=new AudioContext()
    s.ctx.resume().catch(()=>{})
    s.next=0
    $('listen').textContent='Mute output'
  }
}

function leave() {
  const s=session
  session=null
  if(s) {
    clearInterval(s.interval)
    clearInterval(s.clock)
    stopMic(s)
    s.engine?.stop()
    s.ctx?.close()
    s.room?.leave().catch(()=>{})
  }
  $('invite').value=''
  $('invite').readOnly=false
  $('session').hidden=$('copy').disabled=true
  $('join').disabled=$('create').disabled=false
  $('state').textContent='Disconnected'
  $('listen').textContent='Listen on headphones'
  $('sources').replaceChildren()
  status('Left room. Microphone off.')
}

async function join(code) {
  if(!/^[a-f0-9]{64}$/.test(code))return status('Paste the complete invitation from the other device.')
  $('join').disabled=$('create').disabled=$('invite').readOnly=true
  const s=session={inputs:new Map(),clocks:new Map(),received:0,pending:0,failed:0,stats:[]}
  status('Starting signalling…')
  try {
    const {joinRoom}=await import('./peer.js')
    const local=['localhost','127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).get('relay')==='local'
    const room=await joinRoom({roomId:'fusion-'+code.slice(0,16),secret:code.slice(16),
      ...(local?{signallingUrls:['ws://127.0.0.1:3002'],iceServers:[]}: {})})
    if(session!==s)return room.leave()
    s.room=room
    s.engine=createLiveFusion({latencyMs:300,onError:message=>status('Mixer error · '+message),onStats:stats=>{s.stats=stats},onAudioFrame:pcm=>{
      if(!s.ctx || s.ctx.state!=='running')return
      const now=s.ctx.currentTime
      if(s.next<now)s.next=now+.06
      if(s.next>now+.25)return
      schedule(s.ctx,pcm,s.next)
      s.next+=.02
    }})
    room.handleRequest('clock',()=>performance.now())
    room.onMessage(message=>receive(s,message))
    room.onPeer(({peer})=>{
      if(session!==s)return
      if(peer.state==='connected')measure(s,peer.peerId)
      else s.clocks.delete(peer.peerId)
      update(s)
      if(peer.state==='reconnecting')$('state').textContent+=' · reconnecting'
    })
    room.onError(()=>{if(session===s)$('state').textContent='Network error · retrying discovery'})
    s.interval=setInterval(()=>update(s),500)
    s.clock=setInterval(()=>room.peers.forEach(p=>measure(s,p.peerId)),5000)
    $('session').hidden=$('copy').disabled=false
    $('invite').value=code
    update(s)
    status('Room open. Waiting for microphones. Copy the invitation to connect peers.')
  } catch(e) {
    if(session===s){leave();status('Room unavailable. Check WebRTC, signalling and worker support. '+e.name)}
  }
}
$('join').onclick=()=>join($('invite').value.trim())
$('create').onclick=()=>join(Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join(''))
$('copy').onclick=async()=>{
  try {await navigator.clipboard.writeText($('invite').value);$('copy').textContent='Copied'}
  catch {$('invite').type='text';$('invite').select();$('copy').textContent='Copy selection'}
  setTimeout(()=>{$('invite').type='password';$('copy').textContent='Copy'},4000)
}
$('leave').onclick=leave
window.addEventListener('pagehide',()=>{leave();stopPreview()})
$('save').onclick=()=>{
  const report={flags,benchmark:bench?.metrics,room:session && {
    received:session.received,failed:session.failed,sources:session.stats.map(({gain,rms,buffered,missing,dropped,driftPpm})=>({gain,rms,buffered,missing,dropped,driftPpm}))
  }}
  const link=document.createElement('a')
  link.download='audio-fusion.json'
  link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
