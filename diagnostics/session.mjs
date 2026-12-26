import assert from 'node:assert/strict'
import {setImmediate} from 'node:timers/promises'
import {createSpeechFusion} from '../dist/index.js'

// Accelerated game night. The second source sometimes resumes without signalling a leave.
const seconds=Number(process.argv[2]??28800)
assert.ok(Number.isInteger(seconds)&&seconds>=600)
const separation=process.argv[3]
// Opt in only in this standalone Node process, never during timing runs.
// Count explicit Float32Array constructions, including fixture setup.
let pcmHash, bytes=0, arrays=0
if(process.env.PROFILE_PACKETS==='1'){
  const {createHash}=await import('node:crypto')
  pcmHash=createHash('sha256')
  globalThis.Float32Array=new Proxy(Float32Array,{
    construct(target,args,newTarget){
      const array=Reflect.construct(target,args,newTarget)
      bytes+=array.byteLength
      arrays++
      return array
    }
  })
}
const mixer=createSpeechFusion({output:'separated',separation})
// A synchronous accelerated loop can prevent V8 from finishing background
// ArrayBuffer sweeps. Give it two turns outside measured audio work.
async function sampleMemory(minutes){
  if(global.gc){
    global.gc()
    await setImmediate()
    global.gc()
    await setImmediate()
  }
  const {heapUsed,arrayBuffers,rss}=process.memoryUsage()
  console.log(JSON.stringify({minutes,heapUsed,arrayBuffers,rss,peak,rejoins,recovered}))
}
const periods=[19.998,20.002], rates=[16000,48000], next=[0,0]
const packets=rates.map((rate,i)=>Array.from({length:4},(_,phase)=>
  Float32Array.from({length:rate/50},(_,j)=>{
    const a=phase<2 ? .18*Math.sin(600*Math.PI*j/rate) : 0
    const b=phase===1 || phase===2 ? .1*Math.sin(1400*Math.PI*j/rate) : 0
    return i ? b+a*.2 : a+b*.25
  })))
for(const [i,rate] of rates.entries())mixer.addSource(String(i),rate)
let peak=0, splits=0, late=0, loss=0, rejoins=0, recovered=0, deadline=0, maxReturn=0
let absent=false, deferred, noInput=0, checks=0
const costs=new Float64Array(50*seconds)
const start=performance.now()
for(let tick=0;tick<costs.length;tick++){
  const now=20*tick+160, phase=tick%30000, cycle=tick%3000
  const t=performance.now()
  if(cycle===500){
    mixer.removeSource('1')
    absent=true
    deferred=undefined
  }
  if(cycle===600){
    mixer.addSource('1',rates[1])
    absent=false
    rejoins++
    deadline=tick+15
  }
  const muted=phase>=12000 && phase<18000
  if(phase===18000){deadline=tick+15;rejoins++}
  if(deferred && deferred.due<=tick){
    mixer.pushFrame(deferred.packet)
    deferred=undefined
    late++
  }
  for(let i=0;i<2;i++)while((next[i]+1)*periods[i]<=now){
    const seq=next[i]++, time=seq*periods[i]
    if(i && (absent || muted))continue
    if(i && seq%137===12){loss++;continue}
    const packet={id:String(i),time,seq,pcm:packets[i][Math.floor(time/1000)%4]}
    if(i && seq%211===81)deferred={due:tick+18,packet}
    else mixer.pushFrame(packet)
  }
  const block=mixer.pull(now)
  costs[tick]=performance.now()-t
  assert.equal(block.time,20*tick-20)
  assert.equal(block.channels.length,block.overlap?2:1)
  splits+=Number(block.overlap)
  for(const {focus,pcm} of block.channels){
    pcmHash?.update(pcm)
    assert.ok(!absent||focus!=='1')
    assert.ok(pcm instanceof Float32Array && pcm.length===320 && pcm.every(x=>Math.abs(x)<=1))
    if(phase>15170 && phase<15190){noInput++;assert.ok(pcm.every(x=>x===0))}
  }
  const stats=mixer.getStats()
  for(const row of stats)peak=Math.max(peak,row.buffered)
  if(deadline && !muted && stats[1]?.rms>.002){
    recovered++
    maxReturn=Math.max(maxReturn,tick-deadline+15)
    deadline=0
  }
  if(deadline && tick===deadline){assert.ok(muted);deadline=0;rejoins--}
  if(tick%200===80 && !muted && !absent){
    checks++
    assert.ok(block.speech && block.overlap)
  }
  if((tick+1)%3000===0)await sampleMemory((tick+1)/3000)
}
assert.ok(peak<=12 && recovered===rejoins && noInput>0 && checks>0)
mixer.stop()
assert.deepEqual(mixer.getStats(),[])
const wall=(performance.now()-start)/1000
costs.sort()
console.log(JSON.stringify({seconds,separation,wall,splits,late,loss,rejoins,recovered,maxReturn,peak,checks,noInput,
 p95:costs[Math.ceil(.95*costs.length)-1],max:costs.at(-1),over20:costs.reduce((n,x)=>n+(x>20),0)}))
if(pcmHash)console.log(JSON.stringify({bytes,arrays,sha256:pcmHash.digest('hex')}))
