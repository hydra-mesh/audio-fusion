import assert from 'node:assert/strict'
import {cpSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {loadDataset, loadSpeech} from '@hydra-mesh/benchmark-data'

const [directory, build, ...modes] = process.argv.slice(2)
const {createSpeechFusion, createAudioFusion} = await import(pathToFileURL(resolve(build, 'index.js')))
assert(modes.length && modes.every(m=>['near','equal','adaptive','mixed','split','hybrid','gain'].includes(m)))
if(modes.includes('hybrid') || modes.includes('gain')) {
  assert.throws(()=>createSpeechFusion({output:'mixed',separation:'hybrid'}),RangeError,
                'Expected a build supporting hybrid separation')
}
// Keep hybrid front end and routing unchanged, bypass just its final spatial filter.
let gainControl
if(modes.includes('gain')) {
  const temp = mkdtempSync(join(directory,'gain-'))
  for(const name of ['index.js','speech.js','hybrid.js']) cpSync(join(build,name),join(temp,name))
  writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}))
  const path = join(temp,'speech.js')
  const js = readFileSync(path,'utf8')
  const branch = /if \(this.options.separation === 'hybrid'\) \{(?=\s*this.hybrid \?\?=)/g
  assert.equal(js.match(branch)?.length,1,'Expected one hybrid synthesis branch')
  writeFileSync(path,js.replace(branch,'if (false) {'))
  gainControl = (await import(pathToFileURL(join(temp,'index.js')))).createSpeechFusion
}
const save = (name, data) => writeFileSync(join(directory, name), data)
const clips = await loadSpeech('fleurs-smoke', {offline:true})
const {cases} = await loadDataset('tabletop-noise', {offline:true})
const rms = x => Math.sqrt(x.reduce((s,v) => s + v*v,0)/x.length)
const scale = (x,g) => x.map(v => v*g)
const norm = (x,g) => scale(x,g/rms(x))
const noise = (id,g) => norm(cases.find(c=>c.id===id).tracks[0].pcm,g)

function utterance(clip,gain) {
  const x = norm(clip.pcm,gain)
  // Remove leading quiet frames, leaving no adaptation interval before speech.
  for(let i=0;i<x.length;i+=320) if(rms(x.subarray(i,i+320))>.5*gain) return x.slice(i)
  throw Error(clip.id)
}

for(const lang of ['nl','en']) for(const count of [2,3]) {
  const name = lang+count
  const hard = count===3
  const sources = clips.filter(c=>c.language===lang).sort((a,b)=>a.id.localeCompare(b.id))
  const pair = hard ? [sources[1],sources[3]] : [sources[0],sources[2]]
  const dry = [utterance(pair[0],.065), utterance(pair[1],hard ? .021 : .033)]
  const n = Math.ceil(Math.max(...dry.map(x=>x.length))/320)*320+8000
  const fan = noise('fan',hard ? .003 : .0006)
  const dice = noise('dice',hard ? .007 : .001)
  const ids = ['a','b','c'].slice(0,count)
  save(name+'.json',JSON.stringify(pair.map(({id,reference})=>({id,reference}))))
  dry.forEach((x,i)=>save(name+'-'+ids[i]+'.dry',x))
  for(const take of ['a','b','ab']) {
    const prefix = name+'-'+take+'-'
    const inputs = ids.map((_,mic)=>{
      const x = new Float32Array(n)
      for(let t=0;t<n;t++) {
        x[t]=fan[(t+1373*mic)%fan.length]+(dice[t-21000-11*mic]??0)
        dry.forEach((v,seat)=>{
          if(!take.includes(ids[seat])) return
          const local = seat===mic
          const k = t-(local?0:mic===2?23+seat*9:41+seat*14)
          const gain = local ? 1 : mic===2 ? .36 : hard ? .32 : .17
          x[t]+=gain*((v[k]??0)+(hard ? .34 : .12)*(v[k-383-mic*37]??0)+
                     (hard ? .19 : .06)*(v[k-897-seat*47]??0))
        })
      }
      return hard ? scale(x,.24) : x
    })
    for(const mode of modes) {
      if(mode==='near') {
        inputs.slice(0,2).forEach((x,i)=>save(prefix+mode+'-'+ids[i]+'.pcm',x))
        continue
      }
      const mono = ['equal','adaptive'].includes(mode)
      const engine = mode==='gain' ? gainControl({output:'separated',separation:'hybrid'}) :
        mono ? createAudioFusion({mode}) :
        createSpeechFusion(mode==='hybrid'?{output:'separated',separation:'hybrid'}:
                           {output:mode==='mixed'?'mixed':'separated'})
      ids.forEach(id=>engine.addSource(id,16000))
      const tracks=[new Float32Array(n),new Float32Array(n)]
      const flags=[]
      for(let seq=0;seq<n/320+9;seq++) {
        if(seq<n/320) inputs.forEach((x,i)=>engine.pushFrame({
          id:ids[i], seq, time:seq*20, pcm:x.slice(seq*320,seq*320+320)
        }))
        if(seq<8) continue
        const block = engine.pull(seq*20)
        if(mono) {
          assert.equal(block.length,320)
          if(seq<n/320+8) tracks[0].set(block,(seq-8)*320)
        } else if(block.time>=0) {
          assert.equal(block.time,flags.length*20)
          flags.push([block.speech,block.overlap,block.channels.map(c=>c.focus)])
          for(const {focus,pcm} of block.channels) {
            assert.equal(pcm.length,320)
            assert(focus===null || ids.includes(focus))
            if(focus===null) tracks.forEach(y=>y.set(pcm,block.time*16))
            else tracks[ids.indexOf(focus)]?.set(pcm,block.time*16)
          }
        }
      }
      engine.stop()
      if(!mono) {
        assert.equal(flags.length,n/320)
        save(prefix+mode+'.json',JSON.stringify(flags))
      }
      if(mono||mode==='mixed') save(prefix+mode+'-sum.pcm',tracks[0])
      else tracks.forEach((x,i)=>save(prefix+mode+'-'+ids[i]+'.pcm',x))
    }
  }
}
