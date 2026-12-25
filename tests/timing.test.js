import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAudioFusion } from '../dist/index.js'

/** Prepare a constant 20 ms packet at the supplied capture time in ms. */
function frame(seq, value, time = seq * 20, id = 'a', rate = 16000) {
  return { id, seq, time, pcm: new Float32Array(rate / 50).fill(value) }
}

/** Check the whole output, including both sides of each packet boundary. */
function expectBlock(mixer, seq, value) {
  const block = mixer.pull(seq * 20 + 160)
  assert.deepEqual(block, new Float32Array(320).fill(value))
}

for (const [reason, bad] of [
  ['nonfinite PCM with a forward jump', frame(2, NaN, 6000)],
  ['backward jump on a newer sequence', frame(2, .75, -1000)]
]) {
  test(reason + ' cannot erase pending audio', () => {
    const mixer = createAudioFusion()
    mixer.addSource('a', 16000)
    mixer.pushFrame(frame(0, .25))
    mixer.pushFrame(frame(1, .5))
    mixer.pushFrame(bad)
    mixer.pushFrame(frame(2, -.25))
    const [stats] = mixer.getStats()
    assert.equal(stats.resets, 0)
    assert.equal(stats.dropped, 1)
    expectBlock(mixer, 0, .25)
    expectBlock(mixer, 1, .5)
    expectBlock(mixer, 2, -.25)
    mixer.stop()
  })
}

test('playout advances through an empty queue and accepts a suspended source on return', () => {
  const mixer = createAudioFusion()
  mixer.addSource('a', 16000)
  mixer.pushFrame(frame(0, .25))
  expectBlock(mixer, 0, .25)
  for (let seq = 1; seq <= 50; seq++) expectBlock(mixer, seq, 0)
  mixer.pushFrame(frame(2, .5))
  const [stats] = mixer.getStats()
  assert.equal(stats.buffered, 0)
  assert.equal(stats.dropped, 1)
  assert.equal(stats.missing, 50)
  mixer.pushFrame(frame(3, -.25, 1020))
  expectBlock(mixer, 51, -.25)
  assert.equal(mixer.getStats()[0].resets, 1)
  mixer.stop()
})

test('one mic stays continuous across reordered packets, loss and replacement of its peer', () => {
  const mixer = createAudioFusion()
  mixer.addSource('a', 16000)
  mixer.addSource('b', 48000)
  for (const seq of [1, 0, 3, 4]) mixer.pushFrame(frame(seq, (seq + 1) / 8))
  for (let seq = 0; seq < 100; seq++) {
    if (seq === 4) mixer.removeSource('a') // Discard buffered sequence 4.
    if (seq === 75) mixer.addSource('a', 44100)
    if (seq >= 75) mixer.pushFrame(frame(seq - 75, -.25, seq * 20, 'a', 44100))
    const packet = frame(seq, 0, seq * 20, 'b', 48000)
    // Each group of three input samples represents a single output sample.
    for (let i = 0; i < 960; i++) packet.pcm[i] = (seq * 320 + Math.floor(i / 3)) / 32768
    mixer.pushFrame(packet)
    const peer = seq >= 75 ? -.25 : [.125, .25, null, .5][seq]
    const expected = Float32Array.from({ length: 320 }, (_, i) => {
      const current = (seq * 320 + i) / 32768
      return peer == null ? current : (current + peer) / 2
    })
    const block = mixer.pull(seq * 20 + 160)
    assert.ok(block instanceof Float32Array)
    assert.equal(block.length, 320)
    assert.ok(block.every((sample, i) => Math.abs(sample - expected[i]) < 1e-6), 'packet ' + seq)
  }
  for (const stats of mixer.getStats()) {
    assert.equal(stats.missing, 0)
    assert.equal(stats.dropped, 0)
  }
  mixer.stop()
  assert.deepEqual(mixer.getStats(), [])
})
