import { chromium, firefox, webkit } from 'playwright'
import assert from 'node:assert/strict'

/** Terminate a real worker during simultaneous speech and keep sending through the same handle. */
async function exercise({seconds,separation}) {
  const {createLiveSpeechFusion} = await import('./dist/index.js')
  const NativeWorker = window.Worker
  let worker
  window.Worker = class extends NativeWorker {
    constructor(...args) { super(...args); worker = this }
  }
  const elapsed = () => performance.now() - start
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
  const rates = [48000, 44100, 16000, 16000]
  const packets = rates.map((rate, channel) =>
    Float32Array.from({length:rate / 50}, (_, i) =>
      .18 * [1,.16,.4,.7][channel] * Math.sin(600 * Math.PI * i / rate) +
      .14 * [.2,1,.6,.35][channel] * Math.sin(1400 * Math.PI * i / rate)))
  const errors = []
  const result = () => ({blocks:0, signals:0, splits:0, peak:0, gaps:0})
  const normal = result(), fallback = result()
  let phase = normal, last, killed, recovered, firstSignal, rejected = 0, invalid = 0
  const start = performance.now()
  const engine = createLiveSpeechFusion({
    output:'separated',separation,
    onError(message) {
      errors.push(message)
      phase = fallback
      recovered = elapsed()
    },
    onStats(stats) {
      for (const s of stats) phase.peak = Math.max(phase.peak, s.buffered)
    },
    onBlock({time, channels}) {
      phase.blocks++
      if (time <= last || !Number.isFinite(time)) invalid++
      if (last !== undefined && Math.abs(time - last - 20) > .001) phase.gaps++
      last = time
      for (const {pcm} of channels) {
        if (pcm.length !== 320 || !pcm.every(x => Math.abs(x) <= 1)) invalid++
      }
      if (channels.every(c => c.pcm.some(x => Math.abs(x) > .03))) {
        phase.signals++
        if (channels.length === 2) phase.splits++
        if (phase === fallback) firstSignal ??= elapsed()
      }
    }
  })
  window.Worker = NativeWorker
  try {
    rates.forEach((rate, id) => engine.addSource(String(id), rate))
    for (let seq = 0; seq < seconds * 50; seq++) {
      const due = (seq + 1) * 20
      await pause(Math.max(0, due - elapsed()))
      if (seq === Math.floor(seconds * 20)) {
        worker.terminate()
        killed = elapsed()
      }
      packets.forEach((pcm, id) => {
        if (!engine.pushFrame({id:String(id), time:start + seq * 20, seq, pcm})) rejected++
      })
    }
  } finally { engine.stop() }
  const before = normal.blocks + fallback.blocks
  await pause(250)
  return {normal, fallback, errors, invalid, rejected, stale:normal.blocks + fallback.blocks - before,
    detectMs:Math.round(recovered - killed), signalMs:Math.round(firstSignal - killed)}
}

const seconds = Number(process.argv[2] ?? 10)
assert.ok(Number.isInteger(seconds) && seconds >= 8)
for (const type of [chromium, firefox, webkit]) {
  const browser = await type.launch(type === webkit && process.env.WK ? {executablePath:process.env.WK} : {})
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(process.argv[3] ?? 'http://127.0.0.1:3081/')
    const report = await page.evaluate(exercise, {seconds,separation:process.argv[4] ?? 'mask'})
    console.log(type.name(), browser.version(), JSON.stringify(report))
    assert.deepEqual(errors, [])
    assert.equal(report.invalid + report.stale, 0)
    assert.equal(report.errors.length, 1)
    assert.match(report.errors[0], /main thread.*stopped delivering/)
    assert.ok(report.signalMs > report.detectMs && report.signalMs < 1500)
    assert.equal(report.normal.gaps, 0)
    assert.equal(report.fallback.gaps, 0)
    for (const phase of [report.normal, report.fallback]) {
      assert.ok(phase.splits > 25 && phase.peak > 0 && phase.peak <= 128)
    }
  } finally { await browser.close() }
}
