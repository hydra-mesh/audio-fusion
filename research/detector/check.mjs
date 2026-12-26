import {loadSpeech} from '@hydra-mesh/benchmark-data'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const clips=await loadSpeech('fleurs-smoke',{offline:true})
const dutch=await loadSpeech('fleurs-dutch',{offline:true})
const groups={
  development:[[clips[0],clips[4]],[clips[1],clips[5]]],
  check:[[clips[2],clips[6]],[clips[3],clips[7]]],
  hall:[dutch,[...dutch].reverse()],
  alternate:[[clips[0],clips[2]],[clips[6],clips[4]],[clips[1],clips[3]],[clips[7],clips[5]]]
}
const hop=320
const rms=x=>Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length)
function scene(a,b,offset,bleed,noise,group){
  const alternate=group==='alternate'
  const hall=group==='hall'||alternate
  const n=16000+Math.max(a.length,b.length+offset)
  const dry=[a,b].map((x,i)=>{
    const y=new Float32Array(n)
    const gain=(i ? .065 : .025)/(rms(x)||1)
    y.set(x.map(v=>gain*v),8000+i*offset)
    return y
  })
  let seed=alternate?121:903
  const mics=Array.from({length:hall?4:2},(_,j)=>{
    const i=j%2, x=dry[i]
    let low=0
    const y=dry[1-i]
    return x.map((v,t)=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      const background=noise*((seed/2**31)-1)+noise*Math.sin(2*Math.PI*73*t/16000)
      if(!hall)return v+.22*(x[t-147]??0)+bleed*(y[t-27]??0)+.1*(y[t-285]??0)+background
      if(alternate){
        const z=(j<2?1:.7)*v+.22*(x[t-224-j*19]??0)+bleed*(y[t-36]??0)+.13*(y[t-346-j*24]??0)
        low+=(z-low)*.42
        return (i===0?z-.45*low:.3*z+.7*low)+background
      }
      const z=(j<2?1:.6)*v+.32*(x[t-147-j*27]??0)+bleed*(y[t-27]??0)+.2*(y[t-285-j*17]??0)
      low+=(z-low)*.3
      return (i===0?z-.6*low:.4*z+.6*low)+background
    })
  })
  return {mics,dry}
}
function score(createSpeechFusion,{mics,dry},counts,separation){
  const mixer=createSpeechFusion({output:'separated',separation})
  mics.forEach((_,i)=>mixer.addSource(String(i),16000))
  const n=mics[0].length/hop
  for(let seq=0;seq<n+9;seq++){
    const frame=(x,index)=>x.subarray(index*hop,(index+1)*hop)
    if(seq<n)mics.forEach((x,i)=>mixer.pushFrame({id:String(i),seq,time:20*seq,pcm:frame(x,seq)}))
    if(seq<8)continue
    const block=mixer.pull(seq*20)
    const index=seq-9
    assert.equal(block.time,index*20)
    if(index<0)continue
    const [soft,loud]=dry.map(x=>rms(frame(x,index))>.006)
    const add=(metric,hit)=>{
      const row=counts[metric]??={hits:0,total:0}
      row.hits+=Number(hit)
      row.total++
    }
    add(soft||loud?'speech':'inactive',block.speech)
    if(soft||loud)add(soft&&loud?'both':'one',block.overlap)
    if(block.overlap)assert.equal(block.channels.length,2)
  }
  mixer.stop()
}

console.log('build group scene speech/active speech/inactive overlap/both overlap/one')
const builds=process.argv.slice(2)
for(const arg of builds.length?builds:['dist=mask','dist=hybrid']){
  const [path,separation]=arg.split('=')
  const {createSpeechFusion}=await import(pathToFileURL(resolve(path,'index.js')))
  if(separation==='hybrid')assert.throws(
    ()=>createSpeechFusion({output:'mixed',separation}),RangeError,'Expected hybrid support')
  for(const [group,pairs] of Object.entries(groups)){
    for(const [name,offset,bleed,noise] of [
      ['near',640,.18,.002], ['staggered',25600,.35,.006], ['solo',0,.35,.006], ['noise',0,.35,.012]
    ]){
      const counts={}
      for(const [{pcm:a},{pcm:b}] of pairs){
        const quiet=new Float32Array(a.length)
        const x=name==='noise'?quiet:a
        const y=['solo','noise'].includes(name)?quiet:b
        score(createSpeechFusion,scene(x,y,offset,bleed,noise,group),counts,separation)
      }
      console.log(arg,group,name,...['speech','inactive','both','one'].map(k=>
        counts[k]?counts[k].hits+'/'+counts[k].total:'-'))
    }
  }
}
