import {loadDataset, loadSpeech, simulateLivingRoom} from '@hydra-mesh/benchmark-data'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {calibrationCases,measureOffsets} from './calibration.mjs'

const [suite,...args]=process.argv.slice(2)
const hold=process.env.OVERLAP_HOLD_MS
if(hold!==undefined)assert(/^\d+$/.test(hold),'Expected integer milliseconds')
const builds=[]
for(const arg of args){
  const [name,path]=arg.split('=')
  const api=await import(pathToFileURL(resolve(path,'index.js')))
  const createSpeechFusion=options=>api.createSpeechFusion(hold===undefined?options:
    api.resolveSpeechOptions({...options,overlapHoldMs:Number(hold)}))
  const corrections=suite==='calibration'?await measureOffsets(api.estimateInputGainDb):undefined
  builds.push({name,createSpeechFusion,corrections})
}
assert(builds.length)
const hop=320
const fields=['active','speech','idle','trigger','single','falseSplit','both','split','correctPair']
console.log(['scene','method',...fields].join('\t'))

// Check full packets, including a zero-padded final packet and a drain hop.
function replay(tracks,activity,scene,{name,createSpeechFusion},separation,save){
  const engine=createSpeechFusion(separation==='mixed'?{}:{output:'separated',separation})
  const n=Math.ceil(tracks[0].pcm.length/hop)
  const out=save?[new Float32Array(n*hop),new Float32Array(n*hop)]:null
  tracks.forEach(({sampleRateHz,pcm},i)=>{
    assert.equal(sampleRateHz,16000)
    assert.equal(pcm.length,tracks[0].pcm.length)
    engine.addSource(String(i),sampleRateHz)
  })
  const counts=Object.fromEntries(fields.map(k=>[k,0]))
  for(let seq=0;seq<n+9;seq++){
    if(seq<n)tracks.forEach(({pcm},i)=>{
      const part=pcm.subarray(seq*hop,(seq+1)*hop)
      const block=part.length===hop?part:new Float32Array(hop)
      if(block!==part)block.set(part)
      engine.pushFrame({id:String(i),seq,time:20*seq,pcm:block})
    })
    if(seq<8)continue
    const {time,speech,overlap,channels}=engine.pull(20*seq)
    const t=(seq-9)*hop
    assert.equal(time,t/16)
    if(t<0)continue
    for(const {focus,pcm} of channels){
      assert.equal(pcm.length,hop)
      assert(pcm.every(x=>Math.abs(x)<=1))
      if(focus===null)out?.forEach(track=>track.set(pcm,t))
      else out?.[Number(focus)]?.set(pcm,t)
    }
    const voices=activity(t)
    if(voices){counts.active++;counts.speech+=speech}
    else{counts.idle++;counts.trigger+=speech}
    if(voices===1){counts.single++;counts.falseSplit+=overlap}
    if(voices>1){
      counts.both++;counts.split+=overlap
      if(overlap && channels[0].focus==='0' && channels[1].focus==='1')counts.correctPair++
    }
  }
  engine.stop()
  if(out)save(out)
  console.log([scene,name+'-'+separation,...Object.values(counts)].join('\t'))
}

async function ami(){
  for(const id of ['ami-array','ami-headsets']){
    const {cases}=await loadDataset(id)
    assert.equal(cases.length,24)
    for(const c of cases){
      const m=c.metadata
      const words=m.wordActivity??m.wordSamples.map(([a,b])=>[m.speaker,a,b])
      const truth=t=>new Set(words.filter(([,a,b])=>a<=t+160 && t+160<b).map(w=>w[0])).size
      for(const build of builds)for(const mode of ['mask','hybrid'])
        replay(c.tracks,truth,id+'-'+c.id+'-'+m.condition,build,mode)
    }
  }
}

async function game(){
  const {cases}=await loadDataset('tabletop-living-room')
  const {cases:[{metadata}]}=await loadDataset('tabletop-room',{offline:true})
  const truth=t=>metadata.timeline.filter(({startSample:a,samples:n})=>a<=t+160 && t+160<a+n).length
  for(const scene of ['busy','quiet']){
    const tracks=['near','back'].flatMap(s=>cases.find(c=>c.id===scene+'-'+s).tracks)
    for(const build of builds)for(const mode of ['mask','hybrid'])
      replay(tracks,truth,scene,build,mode)
  }
}

async function dutch(){
  const bank=await loadDataset('living-room-ir',{offline:true})
  const pairs=[['11290_9412','3034_2211'],['3798_2211','4396_4370'],['4429_3478','880_795']]
  const paths=[
    {'laptop-left':'IR01','phone-right':'IR21','laptop-back':'IR11','phone-back':'IR20'},
    {'laptop-left':'IR15','phone-right':'IR07','laptop-back':'IR16','phone-back':'IR11'}
  ]
  const rms=x=>Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length)
  for(const [index,pair] of pairs.entries()){
    const scene='nl'+index
    const sources=[]
    for(const [i,id] of pair.entries()){
      const [track]=await loadSpeech('mls-nl',{caseId:id+'_000000'})
      const level=rms(track.pcm)
      sources.push({track:{...track,startSample:i*8000},paths:paths[i],gain:(i?.032:.065)/level,level})
    }
    if(process.env.PCM)writeFileSync(join(process.env.PCM,scene+'.json'),JSON.stringify(sources.map(({track})=>track.reference)))
    for(const take of ['a','b','ab']){
      const inputs=sources.filter((_,i)=>take.includes('ab'[i]))
      const tracks=simulateLivingRoom(inputs,bank)
      if(process.env.PCM){
        assert.equal(tracks[0].device,'laptop-left')
        assert.equal(tracks[1].device,'phone-right')
        const n=Math.ceil(tracks[0].pcm.length/hop)*hop
        sources.forEach(({track,gain},i)=>{
          const seat='ab'[i]
          if(!take.includes(seat))return
          const save=(label,pcm)=>writeFileSync(join(process.env.PCM,[scene,take,label,seat].join('-')+'.pcm'),pcm)
          const near=new Float32Array(n)
          near.set(tracks[i].pcm)
          save('near',near)
          if(take===seat){
            save('dry',track.pcm)
            const scaled=new Float32Array(n)
            scaled.set(track.pcm.map(x=>x*gain),track.startSample)
            save('norm',scaled)
          }
        })
      }
      const truth=t=>inputs.filter(({track:{pcm,startSample},level})=>{
        const j=t-startSample
        return j>=0 && j<pcm.length && rms(pcm.subarray(j,j+hop))>.2*level
      }).length
      const runs=suite==='calibration'?calibrationCases(tracks,builds,scene+'-'+take,builds[0].corrections):builds
      for(const build of runs){
        const save=process.env.PCM?(out=>out.forEach((pcm,i)=>{
          if(take.includes('ab'[i]))writeFileSync(join(process.env.PCM,[scene,take,build.name,'ab'[i]].join('-')+'.pcm'),pcm)
        })):null
        const mode=['mixed','mask'].includes(build.name)?build.name:'hybrid'
        replay(build.tracks??tracks,truth,scene+'-'+take,build,mode,save)
      }
    }
  }
}

assert(['ami','game','dutch','calibration'].includes(suite))
await {ami,game,dutch,calibration:dutch}[suite]()
