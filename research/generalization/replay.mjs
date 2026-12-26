import {readFileSync, writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const [dir, count, ...builds] = process.argv.slice(2)
const ids = ['a','b','c'].slice(0,Number(count))
const inputs = ids.map(id=>new Float32Array(Uint8Array.from(readFileSync(join(dir,id))).buffer))
const n = inputs[0].length
for (const [i,path] of builds.entries()) {
  const api = await import(pathToFileURL(join(path,'index.js')))
  const engines = {equal:api.createAudioFusion(), adaptive:api.createAudioFusion({mode:'adaptive'})}
  if (api.createSpeechFusion) engines.split = api.createSpeechFusion({output:'separated'})
  for (const [mode,engine] of Object.entries(engines)) {
    const tracks = ids.map(()=>new Float32Array(n))
    const flags = []
    ids.forEach(id=>engine.addSource(id,16000))
    for (let seq=0;seq<n/320+9;seq++) {
      if (seq<n/320) inputs.forEach((pcm,j)=>engine.pushFrame({
        id:ids[j], seq, time:seq*20, pcm:pcm.slice(seq*320,seq*320+320)
      }))
      if (seq<8) continue
      const block = engine.pull(seq*20)
      if (mode!=='split') {
        if (seq<n/320+8) tracks.forEach(track=>track.set(block,(seq-8)*320))
      } else if (block.time>=0) {
        assert.equal(block.time,flags.length*20)
        const pair = block.channels.map(c=>c.focus).sort()
        flags.push([block.overlap,block.speech,pair.join('')])
        // Fixed seat mapping. Broadcast combined output, leave absent seats silent.
        for (const {focus,pcm} of block.channels) {
          if (focus===null) tracks.forEach(track=>track.set(pcm,block.time*16))
          else tracks[ids.indexOf(focus)].set(pcm,block.time*16)
        }
      }
    }
    engine.stop()
    const prefix = join(dir,i+'-'+mode)
    tracks.forEach((track,j)=>writeFileSync(prefix+ids[j],track))
    writeFileSync(prefix+'.json',JSON.stringify(flags))
  }
}
