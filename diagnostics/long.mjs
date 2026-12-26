import { createAudioFusion } from '../dist/index.js'
import assert from 'node:assert/strict'
import { cpus } from 'node:os'
import { loadDataset } from '@hydra-mesh/benchmark-data'

const seconds = Number(process.argv[2] ?? 14400)
assert.ok(Number.isInteger(seconds) && seconds > 10, 'Expected whole seconds above 10')
const warmup = 500 // 10 s of virtual audio, including clock acquisition
const durations = new Float64Array(seconds * 50 - warmup)

/** Produce a triangle wave with integer sample corners so linear interpolation is exact. */
function triangle(sample, period) {
  return Math.abs((sample % period) / period - .5) - .25
}

// Keep the analytic oracle above independent from the checked-in WAV inputs.
const { cases: [cycles], manifestSha256 } = await loadDataset('clock-pair', { version: '1.0.0', offline: true })
const sources = cycles.tracks.map(({ sampleRateHz, pcm }, i) => {
  assert.equal(sampleRateHz, 16000)
  assert.equal(pcm.length, 2560)
  const ppm = cycles.metadata.ppm[i]
  const packets = Array.from({ length: 8 }, (_, j) => pcm.subarray(j * 320, j * 320 + 320))
  return { id: ['a','b'][i], ppm, period: [256,512][i], packets, seq: 0, step: 20 * (1 + ppm / 1e6) }
})
assert.equal(sources.length, 2)
assert.deepEqual(sources.map(s => s.ppm), [-100, 100])
const mixer = createAudioFusion()
for (const { id } of sources) mixer.addSource(id, 16000)
let peakQueue = 0, peakError = 0
const started = performance.now()
for (let n = 0; n < seconds * 50; n++) {
  const now = n * 20 + 160
  const start = performance.now()
  for (const s of sources) {
    // Packets become available at the end of capture.
    while ((s.seq + 1) * s.step <= now) {
      const seq = s.seq++
      mixer.pushFrame({ id: s.id, seq, time: seq * s.step, pcm: s.packets[seq % s.packets.length] })
    }
  }
  const block = mixer.pull(now)
  if (n >= warmup) durations[n - warmup] = performance.now() - start
  assert.ok(block instanceof Float32Array && block.length === 320)
  for (const s of mixer.getStats()) peakQueue = Math.max(peakQueue, s.buffered)
  // Compare to the two ideal capture positions at the start of this block.
  const a = n * 320 / (1 + sources[0].ppm / 1e6)
  const b = n * 320 / (1 + sources[1].ppm / 1e6)
  for (let i = 0; i < 320; i++) {
    const expected = (triangle(a + i, sources[0].period) + triangle(b + i, sources[1].period)) / 2
    const error = Math.abs(block[i] - expected)
    if (n >= warmup) peakError = Math.max(peakError, error)
    else if (!(error <= .012)) assert.fail('Unexpected error during clock acquisition at block ' + n)
  }
}
const wallSeconds = (performance.now() - started) / 1000
durations.sort()
const stats = mixer.getStats()
console.log({
  manifestSha256, node: process.version, cpu: cpus()[0]?.model, seconds, wallSeconds,
  p95Ms: durations[Math.ceil(durations.length * .95) - 1], peakQueue, peakError, stats
})
assert.ok(peakQueue <= 12)
assert.ok(peakError < 1e-5)
for (const [i, s] of stats.entries()) {
  assert.ok(Math.abs(s.driftPpm - sources[i].ppm) < .01)
  assert.equal(s.missing, 0)
  assert.equal(s.resets, 0)
  assert.equal(s.dropped, 0)
}
mixer.stop()
assert.deepEqual(mixer.getStats(), [])
