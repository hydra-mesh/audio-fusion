import {createAudioFusion} from '../dist/index.js'
import assert from 'node:assert/strict'
const e=createAudioFusion(), pcm=new Float32Array(320).fill(.25)
const next=[0,0],period=[19.998,20.002]
for(const id of ['0','1'])e.addSource(id,16000)
let max=0, glitches=0
const start=performance.now()
for(let n=0;n<720000;n++){
 for(let i=0;i<2;i++){
  while(next[i]*period[i]<=n*20+160){
   e.pushFrame({id:String(i),time:next[i]*period[i],seq:next[i]++,pcm})
  }
 }
 const block=e.pull(n*20+160)
 if(block[0]!==.25||block[319]!==.25)glitches++
 if(n%50===0)max=Math.max(max,...e.getStats().map(s=>s.buffered))
}
console.log({seconds:(performance.now()-start)/1000,max,glitches,stats:e.getStats()})
assert.equal(glitches,0)
assert.ok(max<=12)
assert.ok(e.getStats().every(s=>Math.abs(Math.abs(s.driftPpm)-100)<.01 && s.missing===0))
