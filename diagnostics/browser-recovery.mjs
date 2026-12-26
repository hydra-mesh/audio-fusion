import {chromium,firefox,webkit} from 'playwright'
import assert from 'node:assert/strict'

// Restrict all faults to the test page and close it after each run.
async function overlapFailures(throttle){
  const {createLiveSpeechFusion,capture}=await import('./dist/index.js')
  const NativeWorker=window.Worker, interval=window.setInterval
  let worker,engine,timer,stopped=false,stale=0,invalid=0,last,peak=0,gaps=0
  let recovery,signal,kill,normal=0,fresh=0,seq=0,polls=0
  const warnings=[]
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const busy=ms=>{
    const deadline=performance.now()+ms
    while(performance.now()<deadline){ /* block the UI thread deliberately */ }
  }
  const tone=hz=>Float32Array.from({length:320},(_,i)=>.2*Math.sin(2*Math.PI*hz*i/16000))
  const a=tone(300),b=tone(700)
  window.Worker=class extends NativeWorker {
    constructor(...args){super(...args);worker=this}
  }
  // Simulate a throttled watchdog even after the UI resumes. Do not throttle DSP ticks.
  window.setInterval=(cb,ms,...args)=>ms>=40?
    interval(()=>{polls++; cb(...args)},throttle?240:ms):interval(cb,ms,...args)
  for(const name of ['WebAssembly','SharedArrayBuffer','AudioContext'])
    Object.defineProperty(window,name,{value:undefined,configurable:true})
  for(const name of ['gpu','mediaDevices'])
    Object.defineProperty(navigator,name,{value:undefined,configurable:true})
  const captureError=await capture(()=>{}).then(()=>null,e=>e.name)
  try {
    engine=createLiveSpeechFusion({
      output:'separated',
      onError(e){warnings.push(e);recovery??=performance.now()},
      onStats(rows){for(const row of rows)peak=Math.max(peak,row.buffered)},
      onBlock({time,channels}){
        if(stopped)stale++
        if(!Number.isFinite(time)||time<=last)invalid++
        if(last!==undefined&&time-last>20.001)gaps++
        last=time
        for(const {pcm} of channels){
          if(pcm.length!==320||!pcm.every(x=>Math.abs(x)<=1))invalid++
        }
        if(channels.length===2&&channels.every(c=>c.pcm.some(x=>Math.abs(x)>.04))){
          if(recovery){signal??=performance.now();fresh++}
          else normal++
        }
      }
    })
    for(const id of ['a','b'])engine.addSource(id,16000)
    timer=interval(()=>{
      const time=performance.now()-20
      engine.pushFrame({id:'a',seq,time,pcm:a})
      engine.pushFrame({id:'b',seq:seq++,time,pcm:b})
    },20)
    await pause(900)
    // A healthy worker should keep running after stalls, including a long UI freeze.
    for(let i=0;i<8;i++){busy(30);await pause(15)}
    for(const duration of [250,300,350,400,700]){busy(duration);await pause(25)}
    await pause(650)
    const premature=warnings.length
    worker.terminate()
    kill=performance.now()
    busy(650)
    for(let i=0;i<125&&fresh<25;i++)await pause(20)
    const beforeStop=warnings.length
    stopped=true
    clearInterval(timer)
    engine.stop()
    await pause(250)
    stale+=warnings.length-beforeStop
    return {throttle,captureError,premature,warnings,normal,fresh,polls,peak,invalid,stale,gaps,
      detectMs:recovery?Math.round(recovery-kill):null,signalMs:signal?Math.round(signal-kill):null}
  }finally{
    clearInterval(timer)
    engine?.stop()
    window.Worker=NativeWorker
    window.setInterval=interval
  }
}

for(const type of [chromium,firefox,webkit])for(const throttle of [true,false]){
  if(process.argv[3]&&process.argv[3]!==type.name())continue
  const browser=await type.launch(type===webkit&&process.env.WK?{executablePath:process.env.WK}:{})
  try{
    const page=await browser.newPage()
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto(process.argv[2]??'http://127.0.0.1:3081/')
    const report=await page.evaluate(overlapFailures,throttle)
    console.log(type.name(),browser.version(),JSON.stringify(report))
    assert.deepEqual(errors,[])
    assert.equal(report.captureError,'NotSupportedError')
    assert.equal(report.invalid+report.stale+report.premature,0)
    assert.ok(report.polls>1)
    assert.equal(report.warnings.length,1)
    assert.match(report.warnings[0],/main thread.*stopped delivering/)
    assert.ok(report.normal>10&&report.fresh>=25)
    assert.ok(report.peak>0&&report.peak<=128)
    assert.ok(report.detectMs>=650&&report.signalMs>report.detectMs&&report.signalMs<2000)
  }catch(e){console.error(type.name(),e.message);process.exitCode=1}
  finally{await browser.close()}
}
