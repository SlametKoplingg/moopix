// audio.js - tiny procedural sound effects, all WebAudio oscillators and noise.
// Nothing is downloaded; the context is created on the first gesture.

class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.muted = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch (err) {
      this.ctx = null;
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.32;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp);
    comp.connect(this.ctx.destination);

    const len = Math.floor(this.ctx.sampleRate * 1.2);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
  }

  unlock() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  get ready() {
    return !!this.ctx && !this.muted;
  }

  now() {
    return this.ctx.currentTime;
  }

  // ------------------------------------------------------------ primitives

  tone(freq, dur, type = 'sine', gain = 0.3, delay = 0, slideTo = null, curve = 'exp') {
    if (!this.ready) return;
    const t = this.now() + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t);
    if (slideTo !== null) {
      if (curve === 'exp') osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      else osc.frequency.linearRampToValueAtTime(Math.max(20, slideTo), t + dur);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  noise(dur, gain = 0.2, filter = 1200, delay = 0, type = 'lowpass', q = 1) {
    if (!this.ready) return;
    const t = this.now() + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(filter, t);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    const offset = Math.random() * 0.4;
    src.start(t, offset, dur + 0.02);
    src.stop(t + dur + 0.03);
  }

  // ------------------------------------------------------------ effects

  mine(id) {
    const base = 120 + (id || 0) * 7;
    this.noise(0.13, 0.28, 900, 0, 'lowpass');
    this.tone(base, 0.1, 'square', 0.12, 0, base * 0.6);
  }

  tick() {
    this.noise(0.045, 0.07, 2200, 0, 'bandpass', 1.6);
  }

  place() {
    this.noise(0.09, 0.16, 500, 0, 'lowpass');
    this.tone(150, 0.07, 'sine', 0.18, 0, 90, 'exp');
  }

  forge() {
    this.tone(90, 0.5, 'sawtooth', 0.14, 0, 420, 'exp');
    this.tone(140, 0.35, 'triangle', 0.1, 0.04, 700, 'exp');
    for (let i = 0; i < 4; i++) this.tone(660 + i * 220, 0.18, 'sine', 0.09, 0.18 + i * 0.06);
    this.noise(0.3, 0.12, 3000, 0.02, 'bandpass', 2);
  }

  forgeOpen() {
    this.tone(180, 0.16, 'square', 0.1, 0);
    this.tone(120, 0.3, 'sawtooth', 0.08, 0.05, 70);
    this.noise(0.18, 0.1, 1800, 0, 'bandpass', 2.5);
  }

  hit() {
    this.noise(0.12, 0.32, 700, 0, 'lowpass');
    this.tone(95, 0.13, 'square', 0.18, 0, 55);
  }

  hurt() {
    this.tone(220, 0.28, 'sawtooth', 0.2, 0, 90, 'exp');
    this.noise(0.16, 0.2, 500, 0, 'lowpass');
  }

  kill() {
    this.noise(0.32, 0.2, 1100, 0, 'bandpass', 1.2);
    this.tone(180, 0.22, 'triangle', 0.12, 0, 70);
  }

  death() {
    this.tone(180, 1.1, 'sawtooth', 0.22, 0, 34, 'exp');
    this.tone(90, 1.3, 'sine', 0.16, 0.05, 28, 'exp');
    this.noise(0.9, 0.14, 600, 0.02, 'lowpass');
  }

  pickup() {
    this.tone(680, 0.09, 'sine', 0.12, 0);
    this.tone(980, 0.12, 'sine', 0.1, 0.07);
  }

  launch() {
    this.tone(120, 0.9, 'sine', 0.2, 0, 700, 'exp');
    this.tone(240, 0.9, 'triangle', 0.1, 0.05, 1400, 'exp');
    this.noise(0.7, 0.14, 2400, 0, 'bandpass', 1.4);
  }

  flip(up) {
    const a = up ? 300 : 900;
    const b = up ? 900 : 300;
    this.tone(a, 0.55, 'sine', 0.16, 0, b, 'exp');
    this.tone(a * 0.5, 0.55, 'triangle', 0.1, 0.03, b * 0.5, 'exp');
  }

  burn() {
    this.noise(0.25, 0.14, 800, 0, 'highpass');
    this.tone(80, 0.18, 'sawtooth', 0.08, 0, 50);
  }

  respawn() {
    this.tone(330, 0.5, 'sine', 0.1, 0, 520, 'exp');
    this.tone(440, 0.6, 'sine', 0.08, 0.08, 660, 'exp');
  }

  win() {
    const notes = [392, 494, 587, 784, 988];
    notes.forEach((n, i) => {
      this.tone(n, 0.9, 'triangle', 0.14, i * 0.13);
      this.tone(n * 2, 0.7, 'sine', 0.06, i * 0.13 + 0.02);
    });
    this.noise(0.5, 0.08, 4000, 0.1, 'highpass');
  }

  deny() {
    this.tone(120, 0.16, 'square', 0.1, 0, 90);
  }

  ui() {
    this.tone(520, 0.06, 'sine', 0.06, 0);
  }
}

export const sfx = new Sfx();
