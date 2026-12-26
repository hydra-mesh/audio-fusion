class Capture extends AudioWorkletProcessor {
  constructor(){
    super()
    this.pool=Array.from({length:8},()=>new Float32Array(sampleRate/50))
    this.port.onmessage=e=>this.pool.push(e.data)
    this.offset=0
    this.seq=0
  }
  /** Keep the capture clock advancing while an input channel is disconnected. */
  process([channels],outputs){
    const input=channels?.[0]
    const length=outputs[0][0].length
    for(let i=0;i<length;i++){
      if(this.offset===0)this.frame=this.pool.pop()
      if(this.frame)this.frame[this.offset]=input?.[i]??0
      if(++this.offset===sampleRate/50){
        const pcm=this.frame
        if(pcm)this.port.postMessage({seq:this.seq,endFrame:currentFrame+i+1,pcm},[pcm.buffer])
        this.seq++
        this.offset=0
      }
    }
    return true
  }
}
registerProcessor('fusion-input',Capture)
