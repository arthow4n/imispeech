// Some browsers expose the microphone and Web Audio without MediaRecorder.
// Keep one bounded mono take in the audio thread. No monitor or network output.
class MonoTake extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.samples = new Float32Array(options.processorOptions.seconds * sampleRate)
    this.count = 0
    this.port.onmessage = () => {
      const view = this.samples.subarray(0,this.count)
      this.port.postMessage(view,[view.buffer])
      this.samples = null
    }
  }
  process(inputs) {
    if (!this.samples) return false
    const mono = inputs[0][0]
    if (mono && this.count < this.samples.length) {
      const chunk = mono.subarray(0,this.samples.length - this.count)
      this.samples.set(chunk,this.count)
      this.count += chunk.length
    }
    return true
  }
}
registerProcessor('mono-take', MonoTake)
