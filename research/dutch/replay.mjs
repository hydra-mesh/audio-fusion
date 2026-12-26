import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const [dir, dist] = process.argv.slice(2)
const {createAudioFusion, createSpeechFusion} = await import(pathToFileURL(join(dist,'index.js')))
const ids = ['a','b']
const inputs = ids.map(id=>new Float32Array(Uint8Array.from(readFileSync(join(dir,id))).buffer))
const n = inputs[0].length
for (const [mode, engine] of Object.entries({
  equal:createAudioFusion(),
  adaptive:createAudioFusion({mode:'adaptive'}),
  mixed:createSpeechFusion(),
  split:createSpeechFusion({output:'separated'})
})) {
  const tracks = ids.map(()=>new Float32Array(n))
  const flags = []
  ids.forEach(id=>engine.addSource(id,16000))
  for (let seq=0;seq<n/320+9;seq++) {
    if(seq<n/320)inputs.forEach((pcm,j)=>engine.pushFrame({
      id:ids[j], seq, time:seq*20, pcm:pcm.slice(seq*320,seq*320+320)
    }))
    if (seq<8) continue
    const block=engine.pull(seq*20)
    if(block instanceof Float32Array){
      if(seq<n/320+8)tracks.forEach(track=>track.set(block,(seq-8)*320))
    }else if(block.time>=0){
      assert.equal(block.time,flags.length*20)
      flags.push([block.speech,block.overlap])
      for(const {focus,pcm} of block.channels){
        // Keep combined audio available to both scoring tracks. No speaker oracle.
        if(focus===null)tracks.forEach(track=>track.set(pcm,block.time*16))
        else tracks[ids.indexOf(focus)].set(pcm,block.time*16)
      }
    }
  }
  engine.stop()
  tracks.forEach((track,i)=>writeFileSync(join(dir,mode+ids[i]),track))
  if(mode==='split')writeFileSync(join(dir,'flags.json'),JSON.stringify(flags))
}
