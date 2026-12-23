class PcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.samples = new Int16Array(3200)
    this.count = 0
    this.port.onmessage = () => {
      if (this.count) this.port.postMessage(this.samples.slice(0, this.count))
      this.port.postMessage(null)
    }
  }

  process(inputs) {
    const audio = inputs[0]?.[0]
    if (!audio) return true
    for (const sample of audio) {
      this.samples[this.count++] = Math.max(-32768, Math.min(32767, sample * 32768))
      if (this.count === this.samples.length) {
        this.port.postMessage(this.samples)
        this.count = 0
      }
    }
    return true
  }
}

registerProcessor('meeting-pcm', PcmProcessor)
