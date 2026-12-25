class Capture extends AudioWorkletProcessor {
  constructor(){
    super()
    this.pool=Array.from({length:8},()=>new Float32Array(sampleRate/50))
    this.port.onmessage=e=>this.pool.push(e.data)
    this.offset=0
    this.seq=0
  }
  process([channels]){
    const input=channels[0]
    if(!input)return true
    for(let i=0;i<input.length;i++){
      if(this.offset===0)this.frame=this.pool.pop()
      if(this.frame)this.frame[this.offset]=input[i]
      if(++this.offset===sampleRate/50){
        const pcm=this.frame
        if(pcm)this.port.postMessage({seq:this.seq,pcm},[pcm.buffer])
        this.seq++
        this.offset=0
      }
    }
    return true
  }
}
registerProcessor('fusion-input',Capture)
