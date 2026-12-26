import {chromium,firefox,webkit} from 'playwright'
import assert from 'node:assert/strict'
const url=process.argv[2]??'http://127.0.0.1:3081/'
for(const type of [chromium,firefox,webkit]){
 if(process.argv[3] && process.argv[3]!==type.name())continue
 const browser=type===firefox && process.env.FIREFOX_PROFILE ? await type.launchPersistentContext(process.env.FIREFOX_PROFILE) : await type.launch(type===chromium && process.env.SYSTEM_CHROME ? {channel:'chrome'} : type===webkit && process.env.WK?{executablePath:process.env.WK}:{})
 try{
  const p=await browser.newPage()
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
  await p.goto(url)
  console.log(type.name(),browser.version?.()??browser.browser().version(),await p.innerText('#caps'))
  await p.click('#run')
  await p.waitForSelector('#results',{timeout:15000})
  assert.equal(await p.locator('#metrics tr').count(),3)
  console.log(await p.innerText('#metrics'))
  for(const key of ['A','B']){await p.click('#play'+key);await p.click('#stop')}
  const download=p.waitForEvent('download')
  await p.click('#save')
  const json=JSON.parse(await (await (await download).createReadStream()).toArray().then(a=>Buffer.concat(a).toString()))
  assert.equal(json.benchmark.length,3)
  assert.ok(json.benchmark.every(x=>Number.isFinite(x.quietDb)&&x.peak>0))
  const result=await p.evaluate(async()=>{
    const {createLiveFusion}=await import('./dist/index.js')
    await import('./peer.js')
    return new Promise((resolve,reject)=>{
      let recovered=false
      const timer=setTimeout(()=>{engine.stop();reject(Error('No output'))},5000)
      const engine=createLiveFusion({
        onError(message){
          if(recovered || !message.includes('Unknown source'))return reject(Error(message))
          recovered=true
        },
        onAudioFrame(pcm){
          if(recovered && pcm.length===320 && pcm[0]===.25){
            engine.stop()
            clearTimeout(timer)
            resolve({sample:pcm[0],afterStop:engine.pushFrame({id:'mic',seq:129,time:performance.now(),pcm})})
          }
        }
      })
      // No acknowledgements can be processed during one synchronous burst.
      const start=performance.now()
      const pcm=new Float32Array(960).fill(.25)
      engine.addSource('mic',48000)
      engine.removeSource('mic')
      for(let seq=0;seq<=128;seq++){
        if(seq===1)engine.addSource('mic',48000)
        const accepted=engine.pushFrame({id:'mic',seq,time:start+20*seq,pcm})
        if(accepted!==(seq<128))return reject(Error('Incorrect pending limit at '+seq))
      }
      pcm.fill(0)
    })
  })
  assert.deepEqual(result,{sample:.25,afterStop:false})
  console.log('worker',result)
  const split=await p.evaluate(async()=>{
    const {createLiveSpeechFusion}=await import('./dist/index.js')
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{engine.stop();reject(Error('Missing overlap'))},5000)
      const engine=createLiveSpeechFusion({output:'separated',onError:reject,onBlock(block){
        if(!block.overlap || !block.channels.every(c=>c.pcm.some(v=>Math.abs(v)>.04)))return
        clearTimeout(timer)
        engine.stop()
        resolve(block.channels.map(c=>[c.focus,c.pcm.length]))
      }})
      const start=performance.now()+100
      for(const id of ['a','b'])engine.addSource(id,16000)
      for(let seq=0;seq<45;seq++)for(const [id,hz] of [['a',300],['b',700]]){
        const pcm=Float32Array.from({length:320},(_,i)=>.2*Math.sin(2*Math.PI*hz*i/16000))
        engine.pushFrame({id,seq,time:start+20*seq,pcm})
      }
    })
  })
  assert.deepEqual(split,[['a',320],['b',320]])
  console.log('speech worker',split)
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
}
