import {chromium, firefox, webkit} from 'playwright'
import assert from 'node:assert/strict'

const duration = Number(process.argv[2] || 10)
assert.ok(Number.isFinite(duration) && duration >= 2, 'Supply at least two seconds')

/** Exercise the built capture and live worker on a user gesture in a fresh page. */
async function prepare(seconds) {
  const {createLiveFusion, capture} = await import('./dist/index.js')
  document.body.innerHTML = '<button>Stream</button>'
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  document.querySelector('button').onclick = async () => {
    const ctx = new AudioContext()
    let engine, release
    try {
      await ctx.resume()
      const osc = ctx.createOscillator()
      const dst = ctx.createMediaStreamDestination()
      osc.connect(dst)
      osc.start()

      // Override the prototype so a fresh navigator wrapper cannot request a real mic.
      let request
      const synthetic = () => request()
      Object.defineProperty(MediaDevices.prototype, 'getUserMedia', {value: synthetic})
      if (navigator.mediaDevices.getUserMedia !== synthetic) throw Error('Missing fixture')
      let stale = 0
      const unexpected = () => stale++
      request = async () => { throw new DOMException('Denied', 'NotAllowedError') }
      const denied = await capture(unexpected).catch(e => e.name)
      if (denied !== 'NotAllowedError') throw Error('Expected denial, got ' + denied)

      const late = ctx.createMediaStreamDestination().stream
      const controller = new AbortController()
      let grant
      request = () => new Promise(resolve => {
        grant = () => resolve(late)
        setTimeout(() => controller.abort(), 0)
      })
      const aborted = await capture(unexpected, controller.signal).catch(e => e.name)
      if (aborted !== 'AbortError') throw Error('Expected cancellation, got ' + aborted)
      grant()
      await wait(100)
      const lateEnded = late.getAudioTracks()[0].readyState === 'ended'

      request = async () => dst.stream
      let stats, inputs = 0, outputs = 0, signal = 0, peakQueue = 0, error
      let stopped = false, previous, gaps = 0, skippedMs = 0
      engine = createLiveFusion({
        latencyMs: 300,
        onError: message => { error = message },
        onStats: values => {
          if (stopped) stale++
          stats = values[0]
          peakQueue = Math.max(peakQueue, stats?.buffered || 0)
        },
        onAudioFrame(pcm, time) {
          if (stopped) stale++
          if (!(pcm instanceof Float32Array) || pcm.length !== 320 ||
              !pcm.every(x => Math.abs(x) <= 1)) error = 'Invalid mono PCM'
          if (!Number.isFinite(time) || time <= previous) error = 'Invalid timestamp'
          if (previous !== undefined && Math.abs(time - previous - 20) > .001) {
            gaps++
            skippedMs += Math.max(0, time - previous - 20)
          }
          previous = time
          outputs++
          if (pcm.some(v => Math.abs(v) > .05)) signal++
        }
      })
      release = await capture(frame => {
        if (stopped) return unexpected()
        if (!inputs++) engine.addSource('tone', frame.sampleRate)
        if (!engine.pushFrame({...frame, id: 'tone'})) error = 'Backpressure'
      })
      await wait(seconds * 1000)
      stopped = true
      release()
      engine.stop()
      await wait(200)
      const ended = dst.stream.getAudioTracks()[0].readyState === 'ended'
      window.report = {inputs, outputs, signal, gaps, skippedMs, peakQueue, stats, error, stale, lateEnded, ended}
    } catch (e) {
      window.report = {error: String(e)}
    } finally {
      release?.()
      engine?.stop()
      await ctx.close()
    }
  }
}

for (const type of [chromium, firefox, webkit]) {
  let browser
  try {
    browser = await type.launch(type === webkit && process.env.WK ? {executablePath: process.env.WK} : {})
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(process.argv[3] || 'http://127.0.0.1:3081/')
    await page.evaluate(prepare, duration)
    await page.click('button')
    await page.waitForFunction(() => window.report, null, {timeout: duration * 1000 + 20000})
    const report = await page.evaluate(() => window.report)
    console.log(type.name(), JSON.stringify(report))
    assert.deepEqual(errors, [])
    assert.ifError(report.error)
    assert.ok(report.signal > duration * 20 && report.peakQueue > 0 && report.peakQueue <= 128)
    assert.ok(report.ended && report.lateEnded && report.stale === 0)
    assert.equal(report.gaps, 0)
  } catch (e) {
    console.error(type.name(), e.message)
    process.exitCode = 1
  } finally { await browser?.close() }
}
