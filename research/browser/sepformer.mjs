import {chromium} from 'playwright'
import {createReadStream} from 'node:fs'
import {createServer} from 'node:http'
import {join} from 'node:path'
import {once} from 'node:events'
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

// Serve a fixed set of verified local assets to a disposable loopback page.
const [ortDir,graph,folder]=process.argv.slice(2)
const files=new Map([
  ['/graph',graph],
  ['/input',join(folder,'raw0.raw')],
  ...['ort.wasm.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm']
    .map(name=>['/'+name,join(ortDir,name)])
])
const server=createServer((req,res)=>{
  if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Separation probe</title>')
  const path=files.get(req.url)
  if(!path)return res.writeHead(404).end()
  res.setHeader('Content-Type',path.endsWith('.mjs')?'text/javascript':
    path.endsWith('.wasm')?'application/wasm':'application/octet-stream')
  createReadStream(path).on('error',()=>res.destroy()).pipe(res)
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
let browser
try {
  browser=await chromium.launch()
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('http://127.0.0.1:'+server.address().port)
  const {pcm,...report}=await page.evaluate(async()=>{
    const gpu=!!navigator.gpu
    const adapter=!!await navigator.gpu?.requestAdapter()
    const ort=await import('/ort.wasm.min.mjs')
    ort.env.wasm.numThreads=1
    let start=performance.now()
    const session=await ort.InferenceSession.create('/graph',{executionProviders:['wasm']})
    const loadMs=Math.round(performance.now()-start)
    const mix=new Float32Array(await (await fetch('/input')).arrayBuffer())
    const timings=[]
    try {
      // One second of the same recording for warm-up, then the whole take.
      for(const size of [16000,mix.length]){
        const mixture=new ort.Tensor('float32',mix.slice(0,size),[1,size])
        start=performance.now()
        const {sources}=await session.run({mixture})
        timings.push(Math.round(performance.now()-start))
        try {
          if(sources.dims.join()!=='1,'+size+',2'||!sources.data.every(Number.isFinite))
            throw Error('Invalid separation output')
          if(size===mix.length)return {gpu,adapter,loadMs,timings,pcm:Array.from(sources.data)}
        }finally{mixture.dispose();sources.dispose()}
      }
    }finally{await session.release()}
  })
  assert.deepEqual(errors,[])
  assert.equal(pcm.length,192000)
  console.log('Chromium',browser.version(),JSON.stringify(report))
  await writeFile(join(folder,'sources.raw'),Float32Array.from(pcm))
}finally{
  await browser?.close()
  server.close()
}
