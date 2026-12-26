import {chromium, firefox, webkit} from 'playwright'
import assert from 'node:assert/strict'

/** Run in a disposable page. Replace only this page's devices and browser APIs. */
async function faults() {
  const {capture,createLiveFusion} = await import('./dist/index.js')
  const failures = []
  let checks = 0
  const check = (ok, message) => {
    checks++
    if (!ok) failures.push(message)
  }
  const wait = ms => new Promise(resolve=>setTimeout(resolve,ms))
  const errorOf = async action => {
    try { await action() } catch (e) { return e }
  }
  const noop = ()=>{}
  const originalWorker = window.Worker
  window.Worker = undefined
  check((await errorOf(()=>createLiveFusion({onAudioFrame:noop})))?.name==='NotSupportedError','missing Worker')
  window.Worker = originalWorker

  // Real module worker. Every rejected packet must release its pending slot.
  const errors = []
  let heard = false
  const live = createLiveFusion({onAudioFrame:p=>{if(p[0]===.25)heard=true},onError:e=>errors.push(e)})
  for(let i=0;i<128;i++)live.pushFrame([null,false,undefined,0][i%4])
  for(let i=0;i<200 && errors.length<128;i++)await wait(10)
  check(errors.length===128,'worker errors')
  live.addSource('x',16000)
  const time=performance.now()
  for(let seq=0;seq<20;seq++)live.pushFrame({id:'x',seq,time:time+seq*20,pcm:new Float32Array(320).fill(.25)})
  for(let i=0;i<100 && !heard;i++)await wait(10)
  check(heard,'worker queue recovered')
  live.stop()

  let worker, terminated=0, failed=false
  window.Worker=class {
    constructor(){worker=this}
    postMessage(){if(failed)throw new DOMException('clone failed','DataCloneError')}
    terminate(){terminated++}
  }
  for(const [options,name] of [[{},'TypeError'],[{onAudioFrame:noop,onStats:1},'TypeError'],
    [{onAudioFrame:noop,mode:'broken'},'RangeError'],[{onAudioFrame:noop,latencyMs:NaN},'RangeError']]){
    check((await errorOf(()=>createLiveFusion(options)))?.name===name,'worker '+Object.keys(options))
  }
  check(!worker,'validation before Worker')
  failed=true
  check((await errorOf(()=>createLiveFusion({onAudioFrame:noop})))?.name==='DataCloneError' && terminated===1,'failed init cleanup')
  failed=false
  const messages=[]
  const broken=createLiveFusion({onAudioFrame:noop,onError:e=>messages.push(e)})
  worker.onerror(new ErrorEvent('error'))
  check(terminated===2 && messages[0]?.length>0 && !broken.pushFrame({}),'fatal worker error')
  broken.stop()
  const throwing=createLiveFusion({onAudioFrame(){throw Error('consumer')},onError:e=>messages.push(e)})
  worker.onmessage({data:{pcm:new Float32Array(320),time:0}})
  check(terminated===3 && messages.at(-1)?.includes('consumer') && !throwing.pushFrame({}),'worker callback failure')
  const corrupt=createLiveFusion({onAudioFrame:noop,onError:e=>messages.push(e)})
  worker.onmessageerror(new Event('messageerror'))
  check(terminated===4 && !corrupt.pushFrame({}),'worker deserialization failure')

  const malformed=createLiveFusion({onAudioFrame:noop,onError:e=>messages.push(e)})
  worker.onmessage({data:null})
  check(terminated===5 && !malformed.pushFrame({}),'malformed worker event')

  for(const payload of [{time:0,pcm:new Float32Array(320).fill(2)},{stats:[null]}]){
    const rejected=createLiveFusion({onAudioFrame:()=>check(false,'unsafe PCM'),onStats:()=>check(false,'unsafe stats'),
      onError:e=>messages.push(e)})
    worker.onmessage({data:payload})
    check(!rejected.pushFrame({}),'reject invalid '+Object.keys(payload))
    rejected.stop()
  }

  const {createLiveSpeechFusion,createSpeechFusion}=await import('./dist/index.js')
  window.Worker=originalWorker
  // A busy UI can prevent receipt of healthy worker messages beyond the watchdog interval.
  const deliveries=[],warnings=[]
  const busy=createLiveSpeechFusion({
    onBlock:b=>deliveries.push(b.time),
    onError:e=>warnings.push(e)
  })
  for(let i=0;i<100 && !deliveries.length;i++)await wait(10)
  const before=deliveries.length
  const resume=performance.now()+700
  while(performance.now()<resume){ /* intentionally block this disposable page */ }
  await wait(400)
  busy.stop()
  check(before>0 && deliveries.length>before+10 && !warnings.length,'healthy worker after blocked UI')
  check(deliveries.every((time,i)=>!i || time>deliveries[i-1]),'ordered worker after blocked UI')

  // Disable optional acceleration and exercise the real CPU path in this page.
  for(const key of ['gpu','hardwareConcurrency'])Object.defineProperty(navigator,key,{value:undefined,configurable:true})
  for(const key of ['WebAssembly','SharedArrayBuffer'])Object.defineProperty(window,key,{value:undefined,configurable:true})
  check(createSpeechFusion().pull(180).channels[0].pcm.length===320,'CPU without acceleration')

  /** A replacement engine must preserve source registration and accept fresh packets. */
  async function fallback(kind){
    let instance,terminated=false
    window.Worker=kind==='absent'?undefined:class {
      constructor(){
        if(kind==='blocked')throw new DOMException('blocked','SecurityError')
        instance=this
      }
      postMessage(data){
        if(kind==='ack' && data.ack)throw new DOMException('Closed','InvalidStateError')
      }
      terminate(){terminated=true}
    }
    const warnings=[],times=[]
    let heard=false
    const engine=createLiveSpeechFusion({output:'separated',separation:'hybrid',latencyMs:80,onError:e=>warnings.push(e),
      onBlock(block){
        times.push(block.time)
        if(block.channels.length===2 && block.channels.every(c=>c.pcm.some(v=>Math.abs(v)>.04)))heard=true
      }})
    for(const id of ['left','right'])engine.addSource(id,16000)
    if(kind==='hung')for(let i=0;i<60&&!terminated;i++)await wait(50)
    if(kind==='stats'){
      instance.onmessage({data:{stats:[{id:'left',gain:1,buffered:129,rms:.1,
        missing:0,dropped:0,resets:0,driftPpm:0}]}})
    }
    if(['future','ack','repeated','focus','sparse','range'].includes(kind)){
      const block={time:kind==='future'?1e12:performance.now()-100,speech:false,overlap:false,
        channels:[{focus:null,pcm:new Float32Array(320)}]}
      if(kind==='repeated')instance.onmessage({data:{block}})
      if(kind==='range')block.channels[0].pcm[319]=-1.5
      if(kind==='sparse')block.channels=new Array(1)
      if(kind==='focus'){
        block.speech=block.overlap=true
        block.channels=['right','left'].map(focus=>({focus,pcm:new Float32Array(320)}))
      }
      instance.onmessage({data:{block}})
      check(times.length===(kind==='repeated'?1:0),kind+' did not deliver suspect block')
    }
    if(kind==='failed')instance.onerror(new ErrorEvent('error'))
    if(kind==='corrupt')instance.onmessage({data:{block:{time:1,channels:[{pcm:new Float32Array(320)}]}}})
    check(!instance || terminated,kind+' detached worker')
    const start=performance.now()+40
    for(let seq=0;seq<24;seq++)for(const [id,hz] of [['left',300],['right',700]]){
      const pcm=Float32Array.from({length:320},(_,i)=>.2*Math.sin(2*Math.PI*hz*i/16000))
      engine.pushFrame({id,seq,time:start+20*seq,pcm})
    }
    for(let i=0;i<100&&!heard;i++)await wait(10)
    check(heard && times.every((v,i)=>!i||v>times[i-1]),kind+' recovered')
    check(warnings.length===1 && warnings[0].includes('main thread'),kind+' notification')
    const count=times.length
    engine.stop()
    await wait(60)
    check(count===times.length && !engine.pushFrame({}),kind+' stopped')
  }
  for(const kind of ['absent','blocked','failed','corrupt','future','ack','hung','repeated','focus','sparse','range','stats']){
    const failure=await errorOf(()=>fallback(kind))
    if(failure)check(false,kind+' '+String(failure))
  }

  let context, node, track, fault
  const reports=[]
  const realContext=window.AudioContext
  window.AudioContext=undefined
  check((await errorOf(()=>capture(noop)))?.name==='NotSupportedError','missing AudioContext')
  window.AudioContext=class {
    constructor(){context=this}
    sampleRate=fault==='rate'?NaN:16000
    state='running'
    audioWorklet={addModule:async()=>{if(fault==='module')throw new Error('module')}}
    async resume(){if(fault==='resume')throw new Error('resume')}
    async close(){this.state='closed';if(fault==='cleanup')throw new Error('close')}
    createMediaStreamSource(){
      if(fault==='connect')throw new Error('connect')
      return {connect:n=>n}
    }
  }
  window.AudioWorkletNode=class {
    constructor(){node=this}
    port={postMessage:noop,close:noop}
    connect(){}
    disconnect(){if(fault==='cleanup')throw new Error('disconnect')}
  }
  Object.defineProperty(navigator,'mediaDevices',{value:undefined,configurable:true})
  check((await errorOf(()=>capture(noop)))?.name==='NotSupportedError' && !context,'missing mediaDevices')
  Object.defineProperty(navigator,'mediaDevices',{value:{
    async getUserMedia(){
      if(fault==='denied')throw new DOMException('denied','NotAllowedError')
      track=Object.assign(new EventTarget(),{readyState:fault==='dead'?'ended':'live',stop(){this.readyState='ended'}})
      return {getTracks:()=>[track],getAudioTracks:()=>[track]}
    }
  },configurable:true})
  const report=e=>reports.push(e)
  for(fault of ['callback','rate','resume','module','denied','dead','connect']){
    context=track=undefined
    const err=await errorOf(()=>capture(fault==='callback'?null:noop))
    check(!!err && (!context || context.state==='closed') && (!track || track.readyState==='ended'),fault)
    if(fault==='callback')check(!context,'callback before permission')
  }
  for(fault of ['packet','unplug','processor','consumer','cleanup','retry']){
    const frames=[]
    reports.length=0
    const stop=await capture(f=>{
      if(fault==='consumer')throw Error('consumer')
      frames.push(f)
    },undefined,report)
    const send=(seq,pcm)=>node.port.onmessage?.({data:{seq,pcm}})
    if(fault==='packet'){
      send(0,new Float32Array(10))
      send(1,new Float32Array(320).fill(NaN))
      send(2,new Float32Array(320).fill(.25))
      check(frames.length===1 && frames[0].seq===2 && reports.length===2,'bad worklet packets')
    }
    if(fault==='consumer')send(0,new Float32Array(320))
    if(fault==='unplug')track.dispatchEvent(new Event('ended'))
    if(fault==='processor')node.onprocessorerror?.(new Event('processorerror'))
    if(['unplug','processor','consumer'].includes(fault))check(context.state==='closed' && reports.length===1,fault)
    if(fault==='retry'){
      send(0,new Float32Array(320).fill(.25))
      send(1,new Float32Array(320).fill(-3))
      check(frames[0]?.pcm[319]===.25 && frames[1]?.pcm[0]===-1,'fresh capture')
    }
    const error=await errorOf(()=>{stop();stop()})
    await wait(10)
    check(!error && track.readyState==='ended' && context.state==='closed' && !node.port.onmessage,'release '+fault)
    if(fault==='cleanup')check(reports.length===2,'cleanup reports')
  }
  window.AudioContext=realContext
  return {checks,failures}
}

for(const engine of [chromium,firefox,webkit]){
  if(process.argv[3] && process.argv[3]!==engine.name())continue
  const browser=await engine.launch(engine===chromium && process.env.SYSTEM_CHROME ? {channel:'chrome'} :
    engine===webkit && process.env.WK ? {executablePath:process.env.WK} : {})
  try{
    const page=await browser.newPage()
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto(process.argv[2]||'http://127.0.0.1:3081/')
    const result=await page.evaluate(faults)
    console.log(engine.name(),browser.version(),result,errors)
    assert.deepEqual([...result.failures,...errors],[])
  }catch(e){console.error(e.message); process.exitCode=1}
  finally{await browser.close()}
}
