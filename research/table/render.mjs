import {readFileSync,writeFileSync} from 'node:fs'
import {createAudioFusion,createSpeechFusion} from '../../dist/index.js'

const [dir,sweep]=process.argv.slice(2)
const read=name=>new Float32Array(new Uint8Array(readFileSync(dir+'/'+name+'.raw')).buffer)
const inputs=[read('a'),read('b')]
const n=inputs[0].length
const ids=['a','b']

/** Replay exactly the same two microphone recordings and flush the analysis window. */
function render(name,options){
  const mixer=options?createSpeechFusion(options):createAudioFusion()
  const tracks=[new Float32Array(n),new Float32Array(n)]
  const flags=[]
  for(const id of ids)mixer.addSource(id,16000)
  for(let seq=0;seq<n/320+9;seq++){
    if(seq<n/320)inputs.forEach((pcm,i)=>mixer.pushFrame({
      id:ids[i],seq,time:20*seq,pcm:pcm.subarray(seq*320,seq*320+320)
    }))
    if(seq<8)continue
    const block=mixer.pull(seq*20)
    if(block instanceof Float32Array){
      if(seq<n/320+8)tracks[0].set(block,(seq-8)*320)
    }else if(block.time>=0){
      flags.push([+block.speech,+block.overlap])
      for(const {focus,pcm} of block.channels)tracks[focus==='b'?1:0].set(pcm,block.time*16)
    }
  }
  mixer.stop()
  for(let i=0;i<2;i++)writeFileSync(dir+'/'+name+i+'.raw',tracks[i])
  writeFileSync(dir+'/'+name+'.json',JSON.stringify(flags))
}

render('raw')
render('mixed',{})
render('split',{output:'separated'})
if(sweep)for(const suppression of [.4,.8,1])for(const dominance of [2,3,6]){
  render('m'+suppression+'_'+dominance,{suppression,dominance})
  render('s'+suppression+'_'+dominance,{output:'separated',suppression,dominance})
}
