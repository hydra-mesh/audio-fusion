import assert from 'node:assert/strict'
import {loadDataset} from '@hydra-mesh/benchmark-data'

// Estimate the simulated offsets once, separately from all scored speech.
export async function measureOffsets(estimateInputGainDb){
  const {cases}=await loadDataset('tabletop-noise',{offline:true})
  const fan=cases.find(c=>c.id==='fan').tracks[0].pcm.slice(0,16000)
  const peak=fan.reduce((m,x)=>Math.max(m,Math.abs(x)),0)
  const ref=fan.map(x=>.125*x/peak)
  const corrections=new Map()
  for(const factor of [.5,2,4]){
    const measured=ref.map((_,i)=>factor*(ref[i-32]??0))
    const db=estimateInputGainDb(ref,measured)
    assert(Math.abs(db+20*Math.log10(factor))<1e-6)
    corrections.set(factor,db)
  }
  return corrections
}

export function calibrationCases(tracks,builds,scene,corrections){
  assert.equal(builds.length,1,'Calibration requires one build')
  assert.deepEqual(tracks.map(t=>t.device),['laptop-left','phone-right','laptop-back','phone-back'])
  const [build]=builds
  const result=[{...build,name:'baseline',tracks}]
  for(const [name,near,back] of [
    ['back',1,2],['nearB',.5,1],['both',.5,2],['loud',1,4]
  ]){
    const factors=[1,near,1,back]
    let clipped=0
    const captured=tracks.map((track,i)=>({
      ...track,
      pcm:track.pcm.map(x=>{
        const sample=x*factors[i]
        if(Math.abs(sample)>1)clipped++
        return Math.max(-1,Math.min(1,sample))
      })
    }))
    console.error([scene,name,clipped].join('\t'))
    const inputGainDb=Object.fromEntries(factors.flatMap((factor,i)=>
      factor===1?[]:[[String(i),corrections.get(factor)]]))
    result.push({...build,name,tracks:captured},{
      name:'fix'+name,tracks:captured,
      createSpeechFusion:options=>build.createSpeechFusion({...options,inputGainDb})
    })
  }
  return result
}
