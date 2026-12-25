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
      const start=performance.now()
      const engine=createLiveFusion({onError:reject,onAudioFrame(pcm){
        if(pcm.length===320 && pcm[0]>.1){engine.stop();resolve(pcm[0])}
      }})
      engine.addSource('mic',48000)
      for(let seq=0;seq<24;seq++)engine.pushFrame({id:'mic',seq,time:start+20*seq,pcm:new Float32Array(960).fill(.25)})
      setTimeout(()=>reject(Error('No output')),4000)
    })
  })
  console.log('worker',result)
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
}
