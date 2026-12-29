// The microphone, as pieces of 40 ms: one channel, 16 bits, 16,000 samples a second.
// Browsers disagree about the rate they record at, so each sample is the average of what it covers.
const RATE = 16_000;
const PIECE = 640;

class Capture extends AudioWorkletProcessor {
  piece = new Int16Array(PIECE);
  filled = 0;
  peak = 0;
  sum = 0;
  count = 0;
  due = 0;

  process([input]) {
    const sound = input?.[0];
    if (!sound) return true;
    for (const sample of sound) {
      this.sum += sample;
      this.count += 1;
      this.due += RATE;
      if (this.due < sampleRate) continue;
      this.due -= sampleRate;
      const value = Math.max(-1, Math.min(1, this.sum / this.count));
      this.sum = this.count = 0;
      this.peak = Math.max(this.peak, Math.abs(value));
      this.piece[this.filled++] = value * 32767;
      if (this.filled < PIECE) continue;
      this.port.postMessage({ sound: this.piece.buffer, peak: this.peak }, [this.piece.buffer]);
      this.piece = new Int16Array(PIECE);
      this.filled = this.peak = 0;
    }
    return true;
  }
}
registerProcessor("capture", Capture);
