// audio.js — every sound is synthesised with WebAudio; no files, no network.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.musicStep = 0;
    this.nextNote = 0;
    this.timer = null;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { this.ctx = new AC(); } catch { this.ctx = null; return; }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  get on() { return this.ctx && !this.muted; }

  tone(freq, dur, type, gain, slide, delay = 0) {
    if (!this.on) return;
    const c = this.ctx;
    const t = c.currentTime + delay;
    const osc = c.createOscillator();
    const amp = c.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(c.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  noise(dur, gain, freq, q) {
    if (!this.on) return;
    const c = this.ctx;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const src = c.createBufferSource();
    src.buffer = buf;
    const filt = c.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = freq;
    filt.Q.value = q || 1;
    const amp = c.createGain();
    amp.gain.value = gain;
    src.connect(filt).connect(amp).connect(c.destination);
    src.start();
  }

  mine(hard) {
    this.noise(0.12, 0.28, hard > 1.4 ? 900 : 1500, 1.2);
    this.tone(hard > 1.4 ? 150 : 210, 0.09, 'square', 0.05, 90);
  }

  place() { this.tone(330, 0.07, 'square', 0.07, 520); this.noise(0.05, 0.1, 2200, 2); }
  forge() { this.tone(196, 0.5, 'triangle', 0.16, 98); this.tone(392, 0.4, 'sine', 0.08, 196, 0.03); this.noise(0.2, 0.16, 700, 0.8); }
  hurt() { this.tone(190, 0.24, 'sawtooth', 0.14, 70); this.noise(0.16, 0.16, 500, 0.7); }
  chime() { this.tone(880, 0.5, 'sine', 0.11, 1320); this.tone(1320, 0.6, 'sine', 0.06, 1760, 0.05); }
  coin() { this.tone(1180, 0.1, 'triangle', 0.08, 1560); }
  swing() { this.noise(0.1, 0.16, 900, 0.6); }
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.6, 'triangle', 0.12, f * 1.01, i * 0.14)); }
  lose() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.7, 'sine', 0.12, f * 0.98, i * 0.18)); }

  startMusic() {
    if (!this.ctx || this.timer) return;
    this.nextNote = this.ctx.currentTime + 0.2;
    const scale = [196, 220, 262, 294, 330, 392, 440, 523];
    const bass = [98, 98, 131, 147, 110, 98, 131, 165];
    const tick = () => {
      if (!this.on) return;
      const c = this.ctx;
      while (this.nextNote < c.currentTime + 0.3) {
        const step = this.musicStep % 32;
        const bar = Math.floor(step / 4) % 8;
        if (step % 4 === 0) this.tone(bass[bar], 0.5, 'triangle', 0.05);
        const note = scale[(step * 3 + bar) % scale.length];
        if (step % 2 === 0) this.tone(note, 0.35, 'sine', 0.035);
        if (step % 8 === 4) this.tone(note * 2, 0.25, 'triangle', 0.022);
        this.musicStep++;
        this.nextNote += 0.19;
      }
    };
    this.timer = setInterval(tick, 120);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) {
      if (this.muted) this.ctx.suspend().catch(() => {});
      else this.ctx.resume().catch(() => {});
    }
  }
}
