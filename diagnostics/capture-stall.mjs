import {chromium,firefox,webkit} from 'playwright'
import assert from 'node:assert/strict'

// Use the actual worklet with a generated input. Stop the UI while audio continues.
async function install(){
  const {capture}=await import('./dist/index.js')
  document.body.innerHTML='<button>Start</button>'
  document.querySelector('button').onclick=async()=>{
    const ctx=new AudioContext()
    let stop
    try{
      await ctx.resume()
      const input=ctx.createMediaStreamDestination()
      const tone=ctx.createOscillator()
      tone.connect(input)
      tone.start()
      const request=async()=>input.stream
      Object.defineProperty(MediaDevices.prototype,'getUserMedia',{value:request})
      if(navigator.mediaDevices.getUserMedia!==request)throw Error('Missing fixture')
      let received=0,previous,backwards=0,skips=0,fresh=0,done=false,late=0
      const errors=[]
      stop=await capture(({seq,time,pcm})=>{
        received++
        if(previous){
          if(time<=previous.time || seq<=previous.seq)backwards++
          skips+=seq-previous.seq-1
        }
        previous={seq,time}
        if(time>performance.now()+20)late++
        if(done && pcm.some(v=>Math.abs(v)>.05))fresh++
      },undefined,e=>errors.push(e.message))
      const deadline=performance.now()+5000
      while(received<50 && performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20))
      const before=received
      const until=performance.now()+700
      while(performance.now()<until){ /* deliberately block this page only */ }
      done=true
      await new Promise(resolve=>setTimeout(resolve,1500))
      window.result={before,backwards,skips,fresh,future:late,errors}
    }catch(error){window.result={error:String(error)}}
    finally{stop?.();await ctx.close()}
  }
}

for(const type of [chromium,firefox,webkit]){
  const browser=await type.launch(type===webkit&&process.env.WK?{executablePath:process.env.WK}:{})
  try{
    const page=await browser.newPage()
    const uncaught=[]
    page.on('pageerror',e=>uncaught.push(e.message))
    await page.goto(process.argv[2]||'http://127.0.0.1:3081/')
    await page.evaluate(install)
    await page.click('button')
    await page.waitForFunction(()=>window.result)
    const result=await page.evaluate(()=>window.result)
    console.log(type.name(),JSON.stringify(result))
    assert.deepEqual(uncaught,[])
    assert.ok(result.before>=50 && result.fresh>20)
    assert.equal(result.backwards,0)
    assert.equal(result.future,0)
    assert.deepEqual(result.errors,[])
  }catch(e){console.error(e.message);process.exitCode=1}
  finally{await browser.close()}
}
