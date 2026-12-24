class Mic extends AudioWorkletProcessor {
  held = new Int16Array(960)
  count = 0
  process([input]) {
    for (const v of input[0] ?? []) {
      this.held[this.count++] = Math.max(-1, Math.min(1, v)) * 32767
      if (this.count === this.held.length) { this.port.postMessage(this.held.slice()); this.count = 0 }
    }
    return true
  }
}
registerProcessor('mic', Mic)
