import {loadSpeech} from '@hydra-mesh/benchmark-data'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const [directory,...builds]=process.argv.slice(2)
const clips=await loadSpeech('fleurs-smoke',{offline:true})

function render(createSpeechFusion,id,rate,data){
  const n=rate/50,frames=data.length/n
  assert.ok(Number.isInteger(frames))
  const engine=createSpeechFusion()
  engine.addSource(id,rate)
  const pcm=new Float32Array(frames*320)
  for(let seq=0;seq<frames+9;seq++){
    if(seq<frames)engine.pushFrame({id,time:20*seq,seq,pcm:data.subarray(seq*n,(seq+1)*n)})
    if(seq<8)continue
    const block=engine.pull(seq*20)
    assert.equal(block.time,(seq-9)*20)
    if(seq>8)pcm.set(block.channels[0].pcm,(seq-9)*320)
  }
  engine.stop()
  return pcm
}

for(const [i,c] of clips.entries()){
  const id=c.language+i
  if(!builds.length){
    writeFileSync(resolve(directory,id+'.txt'),c.reference)
    writeFileSync(resolve(directory,id+'.raw'),c.pcm)
    continue
  }
  const rate=i%2?44100:48000
  for(const build of builds){
    const [name,path]=build.split('=')
    const {createSpeechFusion}=await import(pathToFileURL(resolve(path,'index.js')))
    if(build===builds[0])writeFileSync(resolve(directory,id+'.ref'),render(createSpeechFusion,id,16000,c.pcm))
    for(const scene of ['clean','noise']){
      const bytes=readFileSync(resolve(directory,id+'.'+scene))
      const data=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4)
      assert.equal(data.length,rate*c.pcm.length/16000)
      const pcm=render(createSpeechFusion,id,rate,data)
      writeFileSync(resolve(directory,[id,scene,name,'sum'].join('-')+'.pcm'),pcm)
    }
  }
}
