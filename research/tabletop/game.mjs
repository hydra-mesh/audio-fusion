import {loadDataset,loadSpeech} from '@hydra-mesh/benchmark-data'
import {createSpeechFusion,createAudioFusion} from '../../dist/index.js'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const root=process.argv[2]
const save=(name,pcm)=>writeFileSync(join(root,name+'.pcm'),pcm)
const variants=await loadDataset('tabletop-variants')
const busy=await loadDataset('tabletop-room',{offline:true})
console.log('scene\tmode\tactivity\tspeech\tsingle\tfalse_split\tboth\tsplit\tno_line\ttrigger')
for(const {tracks,id,metadata} of [...busy.cases,...variants.cases]){
  const n=tracks[0].pcm.length/320
  const ids=['a','b']
  const prefix='nl'+id+'-ab-'
  tracks.forEach(({pcm},i)=>save(prefix+'near-'+ids[i],pcm))
  for(const mode of ['equal','adaptive','mixed','mask','hybrid']){
    const basic=mode==='equal'||mode==='adaptive'
    const mono=basic||mode==='mixed'
    const engine=basic?createAudioFusion({mode}):createSpeechFusion(mono?{}:{output:'separated',separation:mode})
    for(const id of ids)engine.addSource(id,16000)
    const outputs=ids.map(()=>new Float32Array(n*320))
    let active=0,hit=0,single=0,extra=0,both=0,split=0,trigger=0
    for(let i=0;i<n+8+(basic?0:1);i++){
      if(i<n)tracks.forEach(({pcm},j)=>engine.pushFrame({id:ids[j],time:i*20,seq:i,pcm:pcm.subarray(i*320,i*320+320)}))
      if(i<8)continue
      const block=engine.pull(i*20)
      if(basic){outputs[0].set(block,(i-8)*320);continue}
      const t=(i-9)*320
      assert.equal(block.time,t/16)
      if(t<0)continue
      const count=metadata.timeline.filter(x=>t+160>=x.startSample && t+160<x.startSample+x.samples).length
      if(count){active++;hit+=block.speech}
      else trigger+=block.speech
      if(count===1){single++;extra+=block.overlap}
      if(count===2){both++;split+=block.overlap}
      for(const {focus,pcm} of block.channels){
        if(focus===null)outputs.forEach(x=>x.set(pcm,t))
        else outputs[ids.indexOf(focus)].set(pcm,t)
      }
    }
    engine.stop()
    if(!basic)console.log([id,mode,active,hit,single,extra,both,split,n-active,trigger].join('\t'))
    if(mono)save(prefix+mode+'-sum',outputs[0])
    else outputs.forEach((pcm,i)=>save(prefix+mode+'-'+ids[i],pcm))
  }
}

// Same duration and start times, without the simulated room or any filtering.
const lines=await loadSpeech('tabletop-lines',{offline:true})
const direct=new Float32Array(160000)
for(const {id,startSample} of busy.cases[0].metadata.timeline){
  direct.set(lines.find(x=>x.id===id).pcm,startSample)
}
save('nlclean-ab-original-sum',direct)
const result=new Float32Array(direct.length)
result.set(lines.find(x=>x.id==='result').pcm,121600)
save('nlresult-a-direct-a',result)
