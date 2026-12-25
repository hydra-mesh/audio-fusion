import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createAudioFusion} from '../dist/index.js'

const maxFloat = 3.4028234663852886e38
const packet = (seq, pcm, time = seq * 20) => ({id:'x', seq, time, pcm})

test('extreme finite PCM cannot poison subsequent adaptive output', () => {
  const mixer = createAudioFusion({mode:'adaptive'})
  mixer.addSource('x', 88200)
  const pcm = new Float32Array(1764).fill(maxFloat)
  mixer.pushFrame(packet(0, pcm))
  mixer.pushFrame(packet(1, pcm.fill(.25)))
  assert.ok(mixer.pull(160).every(x => Math.abs(x - 1) < 1e-6))
  assert.ok(mixer.pull(180).every(x => Math.abs(x - .25) < 1e-6))
})

test('safe sequence numbers preserve packet identity at the upper limit', () => {
  for (const mode of ['equal','adaptive','naive']) {
    const mixer = createAudioFusion({mode})
    mixer.addSource('x',16000)
    for (let i=0;i<2;i++) mixer.pushFrame(packet(Number.MAX_SAFE_INTEGER-1+i,
      new Float32Array(320).fill(.25+i/2), i*20))
    assert.equal(mixer.pull(160)[319], .25)
    assert.equal(mixer.pull(180)[0], .75)
    assert.equal(mixer.pull(200)[0], 0)
  }
})

test('invalid options, frame envelopes and impossible clocks leave the mixer usable', () => {
  for (const options of [null, [], 'adaptive', 0, true]) assert.throws(()=>createAudioFusion(options),TypeError)
  const mixer = createAudioFusion()
  mixer.addSource('x',16000)
  const pcm = new Float32Array(320).fill(.25)
  mixer.pushFrame(packet(0,pcm))
  for (const bad of [null, false, {}, 1, 'x']) assert.throws(()=>mixer.pushFrame(bad),TypeError)
  for (const time of [NaN,Infinity,-Infinity,Number.MAX_VALUE,-Number.MAX_VALUE]) {
    assert.throws(()=>mixer.pushFrame(packet(1,pcm,time)),RangeError)
    assert.throws(()=>mixer.pull(time),RangeError)
  }
  assert.equal(mixer.pull(160)[0],.25)
})

/** Return a repeatable integer draw below the given bound. */
function random(seed) {
  let state = seed
  return n => {
    state = (Math.imul(state,1664525)+1013904223)>>>0
    return Math.floor(state / 2**32 * n)
  }
}

/** Replay a sequence of mutated packets, including valid retries after rejection. */
function exercise(seed, rounds) {
  const pick = random(seed)
  const invalid = [null, undefined, {}, true, '0', NaN, Infinity, -Infinity, 1n]
  for (let i=0;i<rounds;i++) {
    const mode = ['equal','adaptive','naive'][pick(3)]
    const rate = 16000 + 50 * pick(1601)
    const mixer = createAudioFusion({mode,latencyMs:0})
    mixer.addSource('x',rate)
    const pcm = new Float32Array(rate/50)
    for (let seq=0;seq<10;seq++) {
      const bad = invalid[pick(invalid.length)]
      const frame = packet(seq,pcm.fill(.125))
      const context = JSON.stringify({seed,i,seq,mode,rate})
      switch (pick(7)) {
        case 0: case 1: case 2: {
          const field = ['seq','time','pcm'][pick(3)]
          assert.throws(()=>mixer.pushFrame({...frame,[field]:bad}),RangeError,context)
          break
        }
        case 3:
          assert.throws(()=>mixer.pushFrame(packet(seq,pcm.subarray(1))),RangeError,context)
          break
        case 4:
          pcm[pick(pcm.length)] = pick(2) ? NaN : Infinity
          mixer.pushFrame(frame)
          assert.equal(mixer.getStats()[0].buffered,seq && mode!=='naive' ? 1 : 0,context)
          pcm.fill(.125)
          break
        case 5:
          pcm.fill(pick(2) ? maxFloat : -maxFloat)
          break
        default:
          assert.throws(()=>mixer.pull(bad),RangeError,context)
      }
      const expected = Math.min(1,Math.max(-1,pcm[0]))
      mixer.pushFrame(frame)
      pcm.fill(NaN)
      const block = mixer.pull(seq*20)
      assert.equal(block.length,320)
      assert.ok(block.every(x=>Math.abs(x-expected)<1e-6),context)
      const [stats] = mixer.getStats()
      assert.ok(stats.buffered<=1 && Number.isFinite(stats.rms) && stats.gain===1,context)
    }
    mixer.stop()
    assert.deepEqual(mixer.getStats(),[])
    assert.throws(()=>mixer.pull(200),/Stopped/)
  }
}

const rounds = Number(process.env.FUZZ_ROUNDS ?? 100)
assert.ok(Number.isSafeInteger(rounds) && rounds>0,'Expected positive FUZZ_ROUNDS')
for (const seed of [193, 0xabcdef, 0xffffffff]) {
  test('packet mutations seed '+seed,()=>exercise(seed, rounds))
}

test('naive playout keeps lower sequence numbers in arrival order',()=>{
  const mixer=createAudioFusion({mode:'naive'})
  mixer.addSource('x',16000)
  const send=seq=>mixer.pushFrame(packet(seq,new Float32Array(320).fill(seq/4)))
  send(3)
  send(1)
  assert.equal(mixer.pull(160)[0],.75)
  send(2)
  assert.equal(mixer.pull(180)[0],.25)
  assert.equal(mixer.pull(200)[0],.5)
})

test('two-channel playout matches a reference through random loss, reorder and reconnects',()=>{
  const pick=random(437)
  const mixer=createAudioFusion()
  const ids=['a','b']
  const first=[0,0]
  const rates=[16000,48000]
  ids.forEach((id,i)=>mixer.addSource(id,rates[i]))
  for(let start=0;start<rounds*8;start+=8){
    const expected=Array.from({length:8},()=>[])
    const packets=[]
    for(const [i,id] of ids.entries()){
      if(pick(7)===0){
        mixer.removeSource(id)
        rates[i]=[16000,44100,48000,88200,96000][pick(5)]
        mixer.addSource(id,rates[i])
        first[i]=start
      }
      for(let j=0;j<8;j++){
        if(pick(5)===0)continue
        const value=(pick(31)-15)/16
        const pcm=new Float32Array(rates[i]/50).fill(value)
        const frame={id,seq:start+j-first[i],time:(start+j)*20,pcm}
        packets.push(frame)
        if(pick(4)===0)packets.push(frame)
        expected[j].push(value)
      }
    }
    while(packets.length)mixer.pushFrame(packets.splice(pick(packets.length),1)[0])
    for(const [j,values] of expected.entries()){
      const sample=values.length ? values.reduce((a,b)=>a+b)/values.length : 0
      const output=mixer.pull((start+j)*20+160)
      assert.ok(output.every(x=>Math.abs(x-sample)<1e-6),'block '+(start+j))
    }
    for(const stats of mixer.getStats())assert.ok(stats.buffered<=1 && stats.resets===0)
  }
  mixer.stop()
})
