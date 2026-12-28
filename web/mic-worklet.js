class MicrophonePcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sum = 0;
    this.count = 0;
    this.position = 0;
    this.block = new Float32Array(640);
    this.offset = 0;
  }
  process(inputs) {
    const pcm = inputs[0][0];
    if (!pcm) return true;
    for (const sample of pcm) {
      this.sum += sample;
      this.count++;
      this.position += 16000;
      if (this.position < sampleRate) continue;
      this.position -= sampleRate;
      this.block[this.offset++] = this.sum / this.count;
      this.sum = 0;
      this.count = 0;
      if (this.offset === this.block.length) {
        this.port.postMessage(this.block, [this.block.buffer]);
        this.block = new Float32Array(640);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('microphone-pcm', MicrophonePcm);
