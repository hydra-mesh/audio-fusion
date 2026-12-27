import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSpeechFusion,resolveSpeechOptions,estimateInputGainDb} from '../dist/index.js'

const double=20*Math.log10(2)

test('trim is a private per-source snapshot, safe for unusual device IDs',()=>{
  const gains=Object.create(null)
  gains['__proto__']=-double
  const settings=resolveSpeechOptions({inputGainDb:gains})
  gains['__proto__']=0
  assert.equal(settings.inputGainDb['__proto__'],-double)
  for(const inputGainDb of [null,[],true,1,'bad',new Map()])
    assert.throws(()=>createSpeechFusion({inputGainDb}),TypeError)
  for(const db of [NaN,Infinity,-Infinity,'1',true,{},18.01,-18.01])
    assert.throws(()=>createSpeechFusion({inputGainDb:{a:db}}),RangeError)
  assert.throws(()=>createSpeechFusion({inputGainDb:{'':0}}),RangeError)
  assert.deepEqual(JSON.parse(JSON.stringify(settings)),settings)
})

test('fixed trim reverses sensitivity offsets before filtering and survives rejoin',()=>{
  for(const rate of [16000,44100,48000]){
    const inputGainDb={['__proto__']:-double,b:double}
    const options={output:'separated',separation:'hybrid'}
    const source=createSpeechFusion(options)
    const calibrated=createSpeechFusion({...options,inputGainDb})
    inputGainDb.b=0
    const ids=['__proto__','b','constructor']
    let splits=0
    for(let seq=0;seq<32;seq++){
      for(const m of [source,calibrated]){
        if(seq===0)for(const id of ids)m.addSource(id,rate)
        if(seq===12){m.removeSource('b');m.addSource('b',rate)}
      }
      for(const [i,id] of ids.entries()){
        const pcm=Float32Array.from({length:rate/50},(_,j)=>
          [.2,.02,.01][i]*Math.sin(600*Math.PI*j/rate)+[.01,.14,.006][i]*Math.sin(1400*Math.PI*j/rate))
        const frame={id,seq,time:20*seq,pcm}
        source.pushFrame(frame)
        calibrated.pushFrame({...frame,pcm:pcm.map(x=>x*[2,.5,1][i])})
      }
      const block=source.pull(seq*20+160)
      splits+=Number(block.overlap)
      assert.deepEqual(calibrated.pull(seq*20+160),block)
      assert.deepEqual(calibrated.getStats(),source.getStats())
    }
    assert.ok(splits>10)
    source.stop()
    calibrated.stop()
  }
})

test('input clipping precedes trim and amplification saturates safely',()=>{
  for(const [gain,value] of [[-double,.5],[double,1]]){
    const m=createSpeechFusion({inputGainDb:{m:gain}})
    m.addSource('m',16000)
    const pcm=new Float32Array(320).fill(3)
    m.pushFrame({id:'m',pcm,seq:0,time:0})
    m.pull(160)
    assert.equal(m.getStats()[0].rms,value)
    assert.ok(pcm.every(x=>x===3))
    m.stop()
  }
})

test('estimate a fixed gain from a shared sound with lag, hiss, DC and inverted polarity',async()=>{
  const {loadDataset}=await import('@hydra-mesh/benchmark-data')
  const {cases}=await loadDataset('tabletop-noise',{offline:true})
  const fan=cases.find(x=>x.id==='fan').tracks[0].pcm
  const scale=.002/Math.sqrt(fan.reduce((s,v)=>s+v*v,0)/fan.length)
  const ref=fan.slice(100,25700).map(x=>scale*x)
  for(const [db,lag] of [[6,13],[-6,-80],[0,65],[6,80]]){
    let seed=903
    const signal=ref.map((_,i)=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      return .03-10**(db/20)*(scale*fan[100+i-lag]+.00018*(seed/2**31-1))
    })
    assert.ok(Math.abs(estimateInputGainDb(ref,signal)+db)<.15)
  }
  assert.throws(()=>estimateInputGainDb(ref,ref.map((v,i)=>i<12800?v:v*.5)),/Inconsistent/)
  assert.throws(()=>estimateInputGainDb(ref,ref.map(v=>v*10)),/18 dB/)
  assert.throws(()=>estimateInputGainDb(ref,fan.slice(4000,29600)),RangeError)
})

test('calibration refuses invalid, clipped, silent and constant recordings',()=>{
  const ref=Float32Array.from({length:16000},(_,i)=>.1*Math.sin(i*.4))
  assert.throws(()=>estimateInputGainDb(ref,[]),TypeError)
  assert.throws(()=>estimateInputGainDb(ref,new Float32Array(16001)),RangeError)
  const short=ref.subarray(0,15999)
  assert.throws(()=>estimateInputGainDb(short,short),RangeError)
  for(const value of [0,.01,NaN,Infinity,-1,1]){
    const x=ref.slice()
    if(value===0||value===.01)x.fill(value)
    else x[301]=value
    assert.throws(()=>estimateInputGainDb(ref,x),RangeError)
  }
})

test('spoofing the length of calibration input cannot yield a nonfinite trim',()=>{
  const fake=Object.defineProperty(new Float32Array(10),'length',{value:undefined})
  assert.throws(()=>estimateInputGainDb(fake,fake),RangeError)
  const proxy=new Proxy(new Float32Array(16000),{})
  assert.throws(()=>estimateInputGainDb(proxy,proxy),TypeError)
})

test('independent electrical hum cannot stand in for shared calibration audio',()=>{
  const hum=hz=>Float32Array.from({length:16000},(_,i)=>.1*Math.sin(2*Math.PI*hz*i/16000))
  for(const [a,b] of [[50,60],[100,120]])assert.throws(()=>estimateInputGainDb(hum(a),hum(b)),RangeError)
})

test('seeded gain, offset, lag and polarity trials recover only shared signals',()=>{
  let seed=4232355
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**31-1)
  for(let trial=0;trial<120;trial++){
    const lag=Math.round(80*random()),db=trial<2?(trial?18:-18):17*random()
    const offset=.1*random(),scale=(trial%2?-1:1)*10**(db/20)
    const n=16000+Math.floor((1+random())*4000)
    const x=Float32Array.from({length:n+160},()=>.03*random())
    const ref=x.slice(80,n+80)
    const other=ref.map((_,i)=>x[i+80+lag]*scale+(trial<2?0:offset))
    assert.ok(Math.abs(estimateInputGainDb(ref,other)+db)<1e-4)
  }
  const ref=Float32Array.from({length:16000},()=>random()*.2)
  for(let i=0;i<24;i++)assert.throws(()=>estimateInputGainDb(ref,ref.map(()=>.2*random())),RangeError)
})
