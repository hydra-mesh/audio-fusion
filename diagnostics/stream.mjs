import {chromium,firefox,webkit} from 'playwright'
import assert from 'node:assert/strict'
const duration=Number(process.argv[2]||10)
for(const type of [chromium,firefox,webkit]){
 const browser=await type.launch(type===webkit&&process.env.WK?{executablePath:process.env.WK}:{})
 try{
  const page=await browser.newPage()
  await page.goto(process.argv[3]||'http://127.0.0.1:3081/')
  await page.evaluate(async duration=>{
    const {createLiveFusion,capture}=await import('./dist/index.js')
    document.body.innerHTML='<button>Stream</button>'
    document.querySelector('button').onclick=async()=>{
      try{
        const ctx=new AudioContext(), dst=ctx.createMediaStreamDestination(),osc=ctx.createOscillator()
        osc.connect(dst)
        osc.start()
        navigator.mediaDevices.getUserMedia=async()=>dst.stream
        let stats,inputs=0,outputs=0,signal=0,peakQueue=0,error
        const e=createLiveFusion({latencyMs:300,onError:m=>error=m,onStats:s=>{
          stats=s[0]
          peakQueue=Math.max(peakQueue,stats?.buffered||0)
        },onAudioFrame:x=>{
          outputs++
          if(x.some(v=>Math.abs(v)>.05))signal++
        }})
        const stop=await capture(f=>{
          if(!inputs++)e.addSource('tone',f.sampleRate)
          e.pushFrame({...f,id:'tone'})
        })
        await new Promise(resolve=>setTimeout(resolve,duration*1000))
        stop()
        e.stop()
        await ctx.close()
        window.report={inputs,outputs,signal,peakQueue,stats,error,ended:dst.stream.getTracks()[0].readyState}
      }catch(e){window.report={error:String(e)}}
    }
  },duration)
  await page.click('button')
  await page.waitForFunction(()=>window.report,null,{timeout:duration*1000+18000})
  const report=await page.evaluate(()=>window.report)
  console.log(type.name(),JSON.stringify(report))
  assert.ok(!report.error && report.signal>duration*20 && report.ended==='ended')
 }catch(e){console.error(e.message);process.exitCode=1}
 finally{await browser.close()}
}
