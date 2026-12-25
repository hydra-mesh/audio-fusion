import { chromium, firefox, webkit } from 'playwright'
import { createServer } from 'node:http'
import { once } from 'node:events'

const server = createServer((req, res) => {
  if (req.url === '/tone.js') {
    res.setHeader('Content-Type', 'text/javascript')
    res.end(`registerProcessor('meter', class extends AudioWorkletProcessor {
      process([input]) {
        if (input[0]?.some(x => Math.abs(x) > 0.1) && !this.sent) {
          this.port.postMessage({samples: input[0].length, rate: sampleRate})
          this.sent = true
        }
        return true
      }
    })`)
  } else { res.setHeader('Content-Type','text/html'); res.end('<button>Start</button>') }
}).listen(0, '127.0.0.1')
await once(server, 'listening')

async function audio(page) {
  await page.evaluate(() => {
    document.querySelector('button').onclick = async () => {
      try {
        const ctx = window.ctx = new AudioContext()
        window.stage = 'resume'
        await ctx.resume()
        window.stage = 'addModule'
        await ctx.audioWorklet.addModule('/tone.js')
        window.stage = 'render'
        const osc = ctx.createOscillator()
        const meter = new AudioWorkletNode(ctx, 'meter')
        meter.port.onmessage = e => { window.result = e.data }
        osc.connect(meter).connect(ctx.destination)
        osc.start()
      } catch (e) { window.result = String(e) }
    }
  })
  await page.click('button')
  await page.waitForFunction(() => window.result, null, {timeout: 5000}).catch(() => {})
  return page.evaluate(async () => {
    const report = window.result ?? {timeout: window.stage, state: window.ctx?.state, time: window.ctx?.currentTime}
    window.ctx?.close().catch(() => {})
    return report
  })
}

async function rtc(a, b) {
  for (const page of [a, b]) await page.evaluate(() => {
    const pc = window.pc = new RTCPeerConnection({iceServers: []})
    window.candidates = []
    pc.onicecandidate = e => { if (e.candidate) candidates.push(e.candidate.toJSON()) }
    pc.ondatachannel = e => {
      window.rx = e.channel
      rx.binaryType = 'arraybuffer'
      rx.onmessage = m => { window.ok = new Float32Array(m.data)[319] === 0.25 }
    }
    window.describe = async () => {
      await pc.setLocalDescription(pc.remoteDescription ? await pc.createAnswer() : await pc.createOffer())
      return pc.localDescription.toJSON()
    }
  })
  const offer = await a.evaluate(() => {
    window.tx = pc.createDataChannel('pcm')
    tx.onopen = () => tx.send(new Float32Array(320).fill(0.25))
    return describe()
  })
  const answer = await b.evaluate(async s => { await pc.setRemoteDescription(s); return describe() }, offer)
  await a.evaluate(s => pc.setRemoteDescription(s), answer)
  const until = Date.now() + 10000
  while (Date.now() < until) {
    for (const [from, to] of [[a,b],[b,a]]) {
      const ice = await from.evaluate(() => candidates.splice(0))
      for (const candidate of ice) await to.evaluate(c => pc.addIceCandidate(c), candidate)
    }
    if (await b.evaluate(() => window.ok)) return 'received'
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  return Promise.all([a,b].map(p => p.evaluate(() => [pc.iceGatheringState, pc.iceConnectionState, pc.connectionState])))
}

for (const engine of [chromium, firefox, webkit]) {
  if (process.argv[2] && process.argv[2] !== engine.name()) continue
  let browser
  try {
    browser = await engine.launch(engine===webkit && process.env.WK ? {executablePath:process.env.WK} : {})
    console.log(engine.name(), browser.version())
    const pages = await Promise.all([1,2].map(async () => {
      const p = await browser.newPage()
      await p.goto('http://127.0.0.1:' + server.address().port)
      return p
    }))
    const render = await audio(pages[0])
    console.log('audio', render)
    const delivery = await Promise.race([rtc(...pages), new Promise(resolve => {
      setTimeout(() => resolve('negotiation timeout'), 15000).unref()
    })])
    console.log('rtc', delivery)
    if (!(render.samples > 0 && render.rate > 0) || delivery !== 'received') process.exitCode = 1
  } catch (e) {
    console.error(e.message.slice(0,500))
    process.exitCode = 1
  }
  finally { await browser?.close() }
}
server.close()
