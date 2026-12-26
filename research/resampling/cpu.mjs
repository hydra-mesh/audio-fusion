import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const builds=[]
for(const path of process.argv.slice(2)){
  const {createSpeechFusion}=await import(pathToFileURL(resolve(path,'index.js')))
  builds.push({path,createSpeechFusion})
}
for(const rates of [[16000,16000,16000,16000],[48000,44100,16000,16000]]){
 const frames=rates.map((rate,i)=>Float32Array.from({length:rate/50},(_,j)=>
    .18*[1,.16,.4,.7][i]*Math.sin(600*Math.PI*j/rate)+.14*[.2,1,.6,.35][i]*Math.sin(1400*Math.PI*j/rate)))
 const ids=rates.map((_,i)=>String(i))
 const scores=new Map(builds.map(b=>[b,[]]))
 for(let run=-1;run<10;run++)for(const b of builds.reverse()){
   const m=b.createSpeechFusion({output:'separated',separation:'hybrid'})
   rates.forEach((rate,i)=>m.addSource(ids[i],rate))
   const start=process.threadCpuUsage()
   let splits=0
   for(let seq=0;seq<158;seq++){
     frames.forEach((pcm,i)=>m.pushFrame({id:ids[i],seq,time:20*seq,pcm}))
     if(seq>=8)splits+=m.pull(20*seq).overlap
   }
   const {user,system}=process.threadCpuUsage(start)
   if(splits<145)throw Error('Too few split frames '+splits)
   if(run>=0)scores.get(b).push((user+system)/150000)
   m.stop()
 }
 for(const [b,r] of scores){
   r.sort((a,b)=>a-b)
   console.log(rates.join(','),b.path,(r[4]+r[5])/2,r[0],r[9])
 }
}
