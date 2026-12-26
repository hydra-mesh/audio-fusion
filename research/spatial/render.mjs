import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const [directory,build,action]=process.argv.slice(2)
const {createSpeechFusion}=await import(pathToFileURL(resolve(build,'index.js')))
const read=id=>new Float32Array(new Uint8Array(readFileSync(directory+'/'+id+'.raw')).buffer)
const save=(id,pcm)=>writeFileSync(directory+'/'+id+'.raw',pcm)
const input=['a','b'].map(read)
const n=input[0].length
let enhance
if(action){
  const root='../../experiments/node_modules/@sapphi-red/gtcrn-wasm/dist/'
  const {loadGtcrnModule,GtcrnProcessor}=await import(root+'index.js')
  const module=await loadGtcrnModule({wasmBinary:readFileSync(new URL(root+'gtcrn.wasm',import.meta.url))})
  enhance=source=>{
    const model=new GtcrnProcessor(module)
    const result=new Float32Array(source.length)
    try{
      const frame=new Float32Array(model.frameSize)
      for(let i=0;i<source.length;i+=frame.length){
        frame.fill(0)
        frame.set(source.subarray(i,i+frame.length))
        result.set(model.process(frame).subarray(0,source.length-i),i)
      }
    }finally{model.destroy()}
    return result
  }
}
const audio=createSpeechFusion({output:'separated'})
const tracks=[new Float32Array(n),new Float32Array(n)]
const sources=action==='pre'?input.map(enhance):input
for(const id of ['a','b'])audio.addSource(id,16000)
for(let seq=0;seq<n/320+9;seq++){
  if(seq<n/320)sources.forEach((pcm,i)=>audio.pushFrame({
    id:'ab'[i],seq,time:20*seq,pcm:pcm.subarray(seq*320,seq*320+320)
  }))
  if(seq<8)continue
  const block=audio.pull(seq*20)
  if(block.time>=0)for(const {focus,pcm} of block.channels)tracks[focus==='b'?1:0].set(pcm,block.time*16)
}
audio.stop()
tracks.forEach((track,i)=>save('out'+i,action==='post'?enhance(track):track))
